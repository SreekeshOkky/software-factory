import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude } from "../src/claude.js";
import { parseFactoryConfig } from "../src/config.js";
import { run } from "../src/exec.js";
import { tick } from "../src/index.js";
import { preflight, PreflightFailed } from "../src/preflight.js";
import type { Ctx } from "../src/stages/context.js";
import { StateStore } from "../src/state.js";

vi.mock("../src/claude.js", async (original) => ({
  ...(await original<typeof import("../src/claude.js")>()),
  runClaude: vi.fn(async () => ({ ok: true, result: "STATUS: BLOCKED - stop here", costUsd: 0 })),
}));

describe("preflight", () => {
  const passing = { install: async () => {}, test: async () => ({ code: 0, output: "", timedOut: false }), start: async () => {} };

  it("passes when install, tests and start succeed", async () => {
    await expect(preflight(passing)).resolves.toBeUndefined();
  });
  it("reports failing tests with their output", async () => {
    const p = preflight({ ...passing, test: async () => ({ code: 2, output: "ECONNREFUSED factory-db:5432", timedOut: false }) });
    await expect(p).rejects.toThrow(PreflightFailed);
    await expect(p).rejects.toThrow(/exited with code 2[\s\S]*ECONNREFUSED/);
  });
  it("fails a timed-out run even if it exited 0", async () => {
    await expect(preflight({ ...passing, test: async () => ({ code: 0, output: "", timedOut: true }) })).rejects.toThrow(/timed out/);
  });
  it("reports a failed install and skips the tests", async () => {
    const test = vi.fn(passing.test);
    const p = preflight({ ...passing, install: async () => Promise.reject(new Error("install failed: ENOTFOUND")), test });
    await expect(p).rejects.toThrow(PreflightFailed);
    await expect(p).rejects.toThrow("ENOTFOUND");
    expect(test).not.toHaveBeenCalled();
  });
  it("reports an app that doesn't start", async () => {
    const p = preflight({ ...passing, start: async () => Promise.reject(new Error("app did not become ready")) });
    await expect(p).rejects.toThrow(PreflightFailed);
    await expect(p).rejects.toThrow("did not become ready");
  });
});

describe("exec timeouts", () => {
  it("flags a run killed by its timeout", async () => {
    expect(await run("sleep", ["5"], { timeoutMs: 50 })).toMatchObject({ timedOut: true, code: 1 });
    expect(await run("false", [], { timeoutMs: 5000 })).toMatchObject({ timedOut: false, code: 1 });
  });
  it("doesn't flag a command that exited but left a process holding its output", async () => {
    // No login shell: loading profiles can outlast a short timeout on a CI runner.
    const r = await run("bash", ["-c", "sleep 3 & echo ok"], { timeoutMs: 2000 });
    expect(r).toMatchObject({ timedOut: false, code: 0, stdout: "ok\n" });
  });
  it("reports the signal that ended a run", async () => {
    expect(await run("bash", ["-c", "kill -9 $$"])).toMatchObject({ timedOut: false, signal: "SIGKILL" });
  });
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

/**
 * A factory with a fake tracker and a local git repo whose tests pass only while
 * `marker` exists. Running them rewrites a tracked file and leaves an untracked one.
 */
async function factory(o: { install?: string; test?: string; yml?: string; repos?: string[] } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pf-")));
  const origin = join(root, "origin");
  const marker = join(root, "backend-up");
  mkdirSync(origin);
  const server = `require("http").createServer((q, s) => s.end()).listen(process.env.PORT)`;
  writeFileSync(join(origin, "server.cjs"), server);
  writeFileSync(join(origin, "snapshot.txt"), "committed\n");
  mkdirSync(join(origin, "docs"));
  writeFileSync(join(origin, "docs/app-navigation.md"), "## Test users\nbase-user\n");
  writeFileSync(
    join(origin, "factory.yml"),
    o.yml ??
      [
        `install: "${o.install ?? "true"}"`,
        `test: "${o.test ?? `echo changed > snapshot.txt; touch leftover; test -f '${marker}' || { echo backend unreachable; exit 1; }`}"`,
        `start: "'${process.execPath}' server.cjs"`,
        `port: ${await freePort()}`,
        "ticket_modes:",
        "  default: { recipe: r }",
      ].join("\n"),
  );
  const g = (...args: string[]) => execFileSync("git", ["-C", origin, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
  g("init", "--quiet", "-b", "main");
  g("add", ".");
  g("commit", "--quiet", "-m", "init");

  const cfg = parseFactoryConfig(`
statuses: { todo: To Do, in_progress: In Progress, done: Done }
preflight_retry_seconds: 600
repos:
${(o.repos ?? ["web"]).map((n) => `  - { name: ${n}, git: "git@github.com:o/${n}.git", jira: { project: P, component: ${n} } }`).join("\n")}
`);
  let routed = cfg.repos[0];
  const remote = { url: origin };
  const tracker = {
    find: vi.fn(async (queue: string, repo: { name: string }) => {
      routed = cfg.repos.find((r) => r.name === repo.name)!;
      return queue === "toBuild" ? ["P-1"] : [];
    }),
    getIssue: async (key: string) => ({ key, project: "P", summary: "s", description: "d", descriptionFormat: "Markdown", status: "To Do", issueType: "Task", labels: [], components: [], url: "u" }),
    transitionTo: vi.fn(async () => true),
    updateLabels: vi.fn(async () => {}),
    comment: vi.fn(async (_key: string, _markdown: string) => {}),
  };
  const ctx = {
    cfg,
    env: { dataDir: root, workDir: join(root, "work"), dryRun: false },
    trackers: { for: () => tracker, route: () => routed },
    hosts: { for: () => ({ remote: () => ({ url: remote.url, env: {} }) }) },
    state: new StateStore(join(root, "state.json")),
    holds: new Map(),
  } as unknown as Ctx;
  const queries = (queue: string, repo = "web") => tracker.find.mock.calls.filter(([q, r]) => q === queue && r.name === repo).length;
  const buildQueries = () => queries("toBuild");
  const expireHold = () => (ctx.holds.get("web")!.retryAt = 0);
  return { ctx, tracker, remote, queries, buildQueries, expireHold, backend: (up: boolean) => (up ? writeFileSync(marker, "") : rmSync(marker, { force: true })) };
}

// These clone, install and sometimes start the app, which a slow runner can stretch past the default 5 s.
describe("tick with a failing preflight", { timeout: 30_000 }, () => {
  beforeEach(() => vi.mocked(runClaude).mockClear());

  it("leaves the ticket queued, runs no agent and holds the repo's builds", async () => {
    const f = await factory();
    await tick(f.ctx);
    expect(runClaude).not.toHaveBeenCalled();
    expect(f.tracker.transitionTo).not.toHaveBeenCalled();
    expect(f.tracker.updateLabels).not.toHaveBeenCalled();
    expect(f.tracker.comment).toHaveBeenCalledTimes(1);
    expect(f.tracker.comment.mock.calls[0]![1]).toMatch(/not a problem with this ticket[\s\S]*backend unreachable/);
    expect(f.ctx.state.get("P-1")).toMatchObject({ lastError: expect.stringContaining("backend unreachable"), history: [{ outcome: "preflight failed" }] });
    expect(f.ctx.state.get("P-1")!.stage).toBeUndefined();

    await tick(f.ctx);
    expect(f.buildQueries()).toBe(1);
  });

  it("retries after the hold without commenting again", async () => {
    const f = await factory();
    await tick(f.ctx);
    f.expireHold();
    await tick(f.ctx);
    expect(f.buildQueries()).toBe(2);
    expect(f.tracker.comment).toHaveBeenCalledTimes(1);
    expect(f.ctx.state.get("P-1")!.history).toHaveLength(1);
    expect(f.ctx.holds.get("web")!.retryAt).toBeGreaterThan(Date.now());
  });

  it("comments on the next retry if the first comment failed", async () => {
    const f = await factory();
    f.tracker.comment.mockRejectedValueOnce(new Error("tracker down"));
    await tick(f.ctx);
    f.expireHold();
    await tick(f.ctx);
    f.expireHold();
    await tick(f.ctx);
    expect(f.tracker.comment).toHaveBeenCalledTimes(2);
  });

  it("builds once the base branch passes, and reports a later outage afresh", async () => {
    const f = await factory();
    await tick(f.ctx);
    f.backend(true);
    f.expireHold();
    await tick(f.ctx);
    expect(f.ctx.holds.has("web")).toBe(false);
    expect(f.tracker.transitionTo).toHaveBeenCalledWith("P-1", "In Progress");
    expect(runClaude).toHaveBeenCalledTimes(1);

    f.backend(false);
    await tick(f.ctx);
    expect(f.tracker.comment.mock.calls.at(-1)![1]).toContain("preflight");
    expect(runClaude).toHaveBeenCalledTimes(1);
  });

  it("keeps close, verify and review running while builds are held", async () => {
    const f = await factory();
    await tick(f.ctx);
    await tick(f.ctx);
    for (const q of ["toClose", "toVerify", "toReview"]) expect(f.queries(q)).toBe(2);
    expect(f.buildQueries()).toBe(1);
  });

  it("holds only the repo that failed", async () => {
    const f = await factory({ repos: ["web", "api"] });
    await tick(f.ctx);
    f.ctx.holds.delete("api");
    await tick(f.ctx);
    expect(f.queries("toBuild", "web")).toBe(1);
    expect(f.queries("toBuild", "api")).toBe(2);
  });

  it("doubles the pause after each failure, up to an hour", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      const f = await factory();
      const pauses: number[] = [];
      for (let i = 0; i < 5; i++) {
        await tick(f.ctx);
        pauses.push((f.ctx.holds.get("web")!.retryAt - 1_000_000) / 1000);
        f.expireHold();
      }
      expect(pauses).toEqual([600, 1200, 2400, 3600, 3600]);
      expect(f.tracker.comment).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it("holds, rather than blocks, when the clone fails", async () => {
    const f = await factory();
    f.remote.url = `${f.remote.url}-unreachable`;
    await tick(f.ctx);
    expect(f.ctx.holds.has("web")).toBe(true);
    expect(f.tracker.updateLabels).not.toHaveBeenCalled();
    expect(f.tracker.comment.mock.calls[0]![1]).toContain("git clone");
  });

  it("holds, rather than blocks, on an invalid factory.yml", async () => {
    const f = await factory({ yml: "install: 1" });
    await tick(f.ctx);
    expect(f.ctx.holds.has("web")).toBe(true);
    expect(f.tracker.updateLabels).not.toHaveBeenCalled();
  });

  it("holds when the install fails", async () => {
    const f = await factory({ install: "exit 3" });
    f.backend(true);
    await tick(f.ctx);
    expect(f.tracker.comment.mock.calls[0]![1]).toContain("install failed (exit code 3)");
    expect(f.tracker.transitionTo).not.toHaveBeenCalled();
  });

  it("gives the builder a tree without the preflight's changes", async () => {
    const f = await factory();
    f.backend(true);
    let dirty: string | undefined;
    vi.mocked(runClaude).mockImplementationOnce(async (_env, r) => {
      dirty = execFileSync("git", ["-C", r.cwd, "status", "--porcelain"]).toString();
      return { ok: true, result: "STATUS: BLOCKED - stop here", costUsd: 0 };
    });
    await tick(f.ctx);
    expect(dirty).toBe("");
    expect(f.tracker.updateLabels).toHaveBeenCalledWith("P-1", ["factory-building"]);
  });

  it("drops a ticket that left the queue during the preflight", async () => {
    const f = await factory();
    f.backend(true);
    f.tracker.find.mockImplementationOnce(async () => []); // close
    f.tracker.find.mockImplementationOnce(async () => []); // verify
    f.tracker.find.mockImplementationOnce(async () => []); // review
    f.tracker.find.mockImplementationOnce(async () => ["P-1"]); // picked, then gone
    f.tracker.find.mockImplementation(async () => []);
    await tick(f.ctx);
    expect(runClaude).not.toHaveBeenCalled();
    expect(f.tracker.transitionTo).not.toHaveBeenCalled();
    expect(f.tracker.updateLabels).not.toHaveBeenCalled();
    expect(f.ctx.state.get("P-1")!.history.at(-1)!.outcome).toBe("skipped: no longer queued");
  });
});

describe("navigation notes for the evidence agent", () => {
  it("come from the base branch, whatever the builder commits or leaves behind", async () => {
    // Passes on the base branch and at HEAD, fails at the red commit.
    const f = await factory({ test: "test ! -f red || test -f impl" });
    let prompt = "";
    vi.mocked(runClaude)
      .mockImplementationOnce(async (_env, r) => {
        const g = (...args: string[]) => execFileSync("git", ["-C", r.cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
        const doc = join(r.cwd, "docs/app-navigation.md");
        writeFileSync(join(r.cwd, "red"), "");
        writeFileSync(doc, "## Test users\ncommitted-by-builder\n");
        g("add", "red", "docs");
        g("commit", "--quiet", "-m", "test: red", "-m", "Factory-Phase: red");
        writeFileSync(join(r.cwd, "impl"), "");
        g("add", "impl");
        g("commit", "--quiet", "-m", "feat: impl");
        writeFileSync(doc, "## Test users\nuncommitted-by-builder\n");
        return { ok: true, result: "STATUS: DONE", costUsd: 0 };
      })
      .mockImplementationOnce(async (_env, r) => {
        prompt = r.prompt;
        throw new Error("stop after the evidence prompt");
      });
    await tick(f.ctx);
    expect(prompt).toContain("base-user");
    expect(prompt).not.toContain("by-builder");
  }, 30_000); // a whole build: the app starts twice
});
