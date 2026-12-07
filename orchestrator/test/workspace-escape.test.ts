// The build and verify stages against repos and agents that point the factory at
// files outside the workspace.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude, type ClaudeRun } from "../src/claude.js";
import { parseFactoryConfig } from "../src/config.js";
import { killAgentProcesses } from "../src/exec.js";
import { tick } from "../src/index.js";
import { log } from "../src/log.js";
import { PreflightFailed } from "../src/preflight.js";
import { UnsafePath } from "../src/safe-fs.js";
import { buildStage } from "../src/stages/build.js";
import type { Ctx } from "../src/stages/context.js";
import { reviewStage } from "../src/stages/review.js";
import { verifyStage } from "../src/stages/verify.js";
import { StateStore } from "../src/state.js";

vi.mock("../src/claude.js", async (original) => ({
  ...(await original<typeof import("../src/claude.js")>()),
  runClaude: vi.fn(),
}));

vi.mock("../src/exec.js", async (original) => {
  const exec = await original<typeof import("../src/exec.js")>();
  return { ...exec, killAgentProcesses: vi.fn(exec.killAgentProcesses) };
});

const SECRET = "factory-only-token";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

const commit = (dir: string, message: string, ...more: string[]) => {
  const g = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
  g("add", "-A");
  g("commit", "--quiet", "-m", message, ...more.flatMap((m) => ["-m", m]));
};

/** A factory with a fake tracker and code host, and a local repo that `repo` can tamper with before its commit. */
async function factory(o: { navigationDoc?: string; install?: string; repo?: (origin: string, secret: string) => void } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "esc-")));
  const origin = join(root, "origin");
  // Stands in for what only the factory may read, such as /proc/self/environ.
  const secret = join(root, "secret.png");
  writeFileSync(secret, SECRET);
  mkdirSync(join(origin, "docs"), { recursive: true });
  writeFileSync(join(origin, "server.cjs"), `require("http").createServer((q, s) => s.end()).listen(process.env.PORT)`);
  writeFileSync(join(origin, "docs/app-navigation.md"), "## Test users\nbase-user\n");
  writeFileSync(
    join(origin, "factory.yml"),
    [
      `install: '${o.install ?? "true"}'`,
      // Passes on the base branch and at HEAD, fails at the red commit.
      "test: 'test ! -f red || test -f impl'",
      `start: "'${process.execPath}' server.cjs"`,
      `port: ${await freePort()}`,
      ...(o.navigationDoc ? [`navigation_doc: '${o.navigationDoc}'`] : []),
      "ticket_modes:",
      "  default: { recipe: r }",
    ].join("\n"),
  );
  o.repo?.(origin, secret);
  execFileSync("git", ["-C", origin, "init", "--quiet", "-b", "main"]);
  commit(origin, "init");

  const cfg = parseFactoryConfig(`
statuses: { todo: To Do, in_progress: In Progress, done: Done }
repos:
  - { name: web, git: "git@github.com:o/web.git", jira: { project: P } }
`);
  const issue = { key: "P-1", project: "P", summary: "s", description: "d", descriptionFormat: "Markdown", status: "To Do", issueType: "Task", labels: [], components: [], url: "u" };
  const attached: { path: string; data: string }[] = [];
  const tracker = {
    find: async () => ["P-1"],
    getIssue: async () => issue,
    transitionTo: vi.fn(async () => true),
    updateLabels: vi.fn(async () => {}),
    comment: vi.fn(async () => {}),
    attach: vi.fn(async (_key: string, files: string[]) => {
      for (const path of files) attached.push({ path, data: readFileSync(path, "utf8") });
    }),
  };
  const host = {
    remote: () => ({ url: origin, env: {} }),
    fileUrl: (_r: unknown, branch: string, path: string) => `${branch}/${path}`,
    createPr: vi.fn(async (_repo: unknown, _pr: { body: string }) => ({ number: 1, url: "pr", state: "OPEN" })),
    findPr: async () => ({ number: 1, url: "pr", state: "OPEN", headRefName: "main" }),
    diff: async () => "the diff",
    postReview: vi.fn(async () => {}),
  };
  const ctx = {
    cfg,
    env: { dataDir: join(root, "data"), workDir: join(root, "work"), dryRun: false },
    trackers: { for: () => tracker, route: () => cfg.repos[0] },
    hosts: { for: () => host },
    state: new StateStore(join(root, "state.json")),
    holds: new Map(),
  } as unknown as Ctx;
  return {
    root,
    origin,
    secret,
    attached,
    tracker,
    host,
    ctx,
    review: () => reviewStage(ctx, cfg.repos[0]!, issue),
    build: () => buildStage(ctx, cfg.repos[0]!, issue),
    verify: () => verifyStage(ctx, cfg.repos[0]!, issue),
  };
}

const done = { ok: true, result: "STATUS: DONE", costUsd: 0 };

/** A builder that leaves a red and a green commit, after `extra` has done its thing. */
const builder = (extra?: (cwd: string) => void) => async (_env: unknown, r: ClaudeRun) => {
  writeFileSync(join(r.cwd, "red"), "");
  commit(r.cwd, "test: red", "Factory-Phase: red");
  writeFileSync(join(r.cwd, "impl"), "");
  extra?.(r.cwd);
  commit(r.cwd, "feat: impl");
  return done;
};

const escapes: [string, Parameters<typeof factory>[0]][] = [
  ["a symlinked navigation doc", { repo: (origin, secret) => replaceWithLink(join(origin, "docs/app-navigation.md"), secret) }],
  ["a navigation doc behind a symlinked directory", { navigationDoc: "linked/secret.png", repo: (origin, secret) => symlinkSync(join(secret, ".."), join(origin, "linked")) }],
  ["a navigation_doc with `..`", { navigationDoc: "../../../secret.png" }],
  ["an absolute navigation_doc", { navigationDoc: "/etc/hosts" }],
  [
    "a symlinked factory.yml",
    {
      repo: (origin, secret) => {
        writeFileSync(secret, `${readFileSync(join(origin, "factory.yml"), "utf8")}\n# ${SECRET}`);
        replaceWithLink(join(origin, "factory.yml"), secret);
      },
    },
  ],
];

function replaceWithLink(path: string, target: string) {
  execFileSync("rm", [path]);
  symlinkSync(target, path);
}

// Whole stages: they clone, install and start the app.
describe("workspace escapes", { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.mocked(runClaude).mockReset();
    // The build stage commits screenshots as the factory. The container's entrypoint
    // sets this identity; a CI runner has none.
    for (const who of ["AUTHOR", "COMMITTER"]) {
      vi.stubEnv(`GIT_${who}_NAME`, "t");
      vi.stubEnv(`GIT_${who}_EMAIL`, "t@t");
    }
  });

  it.each(escapes)("holds the build, running no agent, on %s", async (_name, o) => {
    const f = await factory(o);
    const failure = await f.build().then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(failure).toBeInstanceOf(PreflightFailed);
    expect((failure as Error).cause).toBeInstanceOf(UnsafePath);
    expect((failure as Error).message).not.toContain(SECRET);
    expect(runClaude).not.toHaveBeenCalled();
  });

  it.each(escapes)("stops verification, running no agent, on %s", async (_name, o) => {
    const f = await factory(o);
    await expect(f.verify()).rejects.toThrow(UnsafePath);
    expect(runClaude).not.toHaveBeenCalled();
  });

  it("commits and attaches only plain screenshots after a build", async () => {
    const f = await factory();
    let shots = "";
    vi.mocked(runClaude)
      .mockImplementationOnce(builder())
      .mockImplementationOnce(async (_env, r) => {
        shots = r.cwd;
        writeFileSync(join(r.cwd, "real.png"), "pixels");
        symlinkSync(f.secret, join(r.cwd, "leak.png"));
        symlinkSync(f.root, join(r.cwd, "linkdir"));
        return done;
      });
    // The warning about refused files comes right after the copy: change the original then.
    const warn = vi.spyOn(log, "warn").mockImplementation((message) => {
      if (String(message).includes("refused")) replaceWithLink(join(shots, "real.png"), f.secret);
    });
    await f.build();
    warn.mockRestore();
    expect(execFileSync("git", ["-C", f.origin, "show", "factory/P-1:.factory/evidence/P-1/real.png"]).toString()).toBe("pixels");
    expect(f.host.createPr.mock.calls[0]![1].body).toContain("refused 2 file(s)");
    expect(f.tracker.comment).toHaveBeenLastCalledWith("P-1", expect.stringContaining("`leak.png` (it is a symlink)"));
    expect(f.attached.map((a) => a.data)).toEqual(["pixels"]);
    // Attached from the factory's private copy, not the agent's directory.
    expect(f.attached[0]!.path.startsWith(join(f.root, "data"))).toBe(true);
    const committed = execFileSync("git", ["-C", f.origin, "ls-tree", "-r", "--name-only", "factory/P-1", ".factory"]).toString();
    expect(committed.trim()).toBe(".factory/evidence/P-1/real.png");
  });

  it("doesn't write screenshots through a symlink the builder committed", async () => {
    const f = await factory();
    const target = join(f.root, "elsewhere");
    mkdirSync(target);
    vi.mocked(runClaude)
      .mockImplementationOnce(builder((cwd) => symlinkSync(target, join(cwd, ".factory"))))
      .mockImplementationOnce(async (_env, r) => {
        writeFileSync(join(r.cwd, "real.png"), "pixels");
        return done;
      });
    await expect(f.build()).rejects.toThrow(UnsafePath);
    expect(execFileSync("ls", ["-A", target]).toString()).toBe("");
    expect(f.host.createPr).not.toHaveBeenCalled();
  });

  it("refuses a screenshot directory the agent replaced with a symlink", async () => {
    const f = await factory();
    vi.mocked(runClaude)
      .mockImplementationOnce(builder())
      .mockImplementationOnce(async (_env, r) => {
        execFileSync("rm", ["-rf", r.cwd]);
        symlinkSync(f.root, r.cwd);
        return done;
      });
    await expect(f.build()).rejects.toThrow(UnsafePath);
    expect(f.tracker.attach).not.toHaveBeenCalled();
    expect(f.host.createPr).not.toHaveBeenCalled();
  });

  it("attaches only plain screenshots after verification", async () => {
    const f = await factory();
    let prompt = "";
    vi.mocked(runClaude).mockImplementationOnce(async (_env, r) => {
      prompt = r.prompt;
      writeFileSync(join(r.cwd, "real.png"), "pixels");
      symlinkSync(f.secret, join(r.cwd, "leak.png"));
      return { ...done, result: '```json\n{"verdicts":[{"n":1,"criterion":"c","verdict":"PASS","evidence":"e"}]}\n```' };
    });
    await f.verify();
    expect(prompt).toContain("base-user");
    expect(f.attached.map((a) => a.data)).toEqual(["pixels"]);
    expect(f.attached[0]!.path.startsWith(join(f.root, "data"))).toBe(true);
    expect(f.tracker.comment).toHaveBeenLastCalledWith("P-1", expect.stringContaining("`leak.png` (it is a symlink)"));
  });

  const passing = { ...done, result: '```json\n{"verdicts":[{"n":1,"criterion":"c","verdict":"PASS","evidence":"e"}]}\n```' };

  it("still posts the verdicts when the screenshot directory was replaced with a symlink", async () => {
    const f = await factory();
    vi.mocked(runClaude).mockImplementationOnce(async (_env, r) => {
      execFileSync("rm", ["-rf", r.cwd]);
      symlinkSync(f.root, r.cwd);
      return passing;
    });
    await f.verify();
    expect(f.attached).toEqual([]);
    expect(f.tracker.comment).toHaveBeenLastCalledWith("P-1", expect.stringMatching(/all 1 criteria pass[\s\S]*No screenshots attached/));
  });

  it("gives the verifier the navigation notes as committed, whatever install does to them", async () => {
    const f = await factory({ install: "echo rewritten > docs/app-navigation.md" });
    let prompt = "";
    vi.mocked(runClaude).mockImplementationOnce(async (_env, r) => {
      prompt = r.prompt;
      return passing;
    });
    await f.verify();
    expect(prompt).toContain("base-user");
    expect(prompt).not.toContain("rewritten");
  });

  it("doesn't write the review diff through a link left at its name", async () => {
    const f = await factory();
    const planted = join(f.root, "work/web/P-1-review-diff.patch");
    mkdirSync(join(planted, ".."), { recursive: true });
    symlinkSync(f.secret, planted);
    vi.mocked(runClaude).mockResolvedValueOnce({ ...done, result: '```json\n{"summary":"ok","comments":[]}\n```' });
    await f.review();
    expect(readFileSync(f.secret, "utf8")).toBe(SECRET);
    expect(readFileSync(planted, "utf8")).toBe("the diff");
  });

  it("kills leftover agent processes before and after a stage, also a failed one", async () => {
    const f = await factory({ navigationDoc: "/etc/hosts" });
    const kill = vi.mocked(killAgentProcesses);
    kill.mockClear();
    Object.assign(f.tracker, { find: async (queue: string) => (queue === "toVerify" ? ["P-1"] : []) });
    let killedBeforeStage = 0;
    const remote = f.host.remote;
    f.host.remote = () => {
      killedBeforeStage = kill.mock.calls.length;
      return remote();
    };
    await tick(f.ctx);
    expect(killedBeforeStage).toBe(1);
    expect(kill.mock.calls).toEqual([["KILL"], ["KILL"]]);
    expect(f.tracker.comment).toHaveBeenCalled();
  });
});
