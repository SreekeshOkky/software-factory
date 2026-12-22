// What the factory checks is what it pushes and what the reviewer reads, and a
// killed factory leaves no ticket stranded.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude } from "../src/claude.js";
import { parseFactoryConfig } from "../src/config.js";
import { splitComments } from "../src/hosts/diff.js";
import { GitHub } from "../src/hosts/github/index.js";
import { recoverInterrupted } from "../src/index.js";
import { buildStage } from "../src/stages/build.js";
import { Blocked, type Ctx } from "../src/stages/context.js";
import { verifyStage } from "../src/stages/verify.js";
import { StateStore } from "../src/state.js";

vi.mock("../src/claude.js", async (original) => ({
  ...(await original<typeof import("../src/claude.js")>()),
  runClaude: vi.fn(),
}));

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "pipe" }).toString();
const commit = (dir: string, message: string, ...more: string[]) => {
  git(dir, "add", "-A");
  git(dir, "commit", "--quiet", "-m", message, ...more.flatMap((m) => ["-m", m]));
};
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });
const tempDir = (name: string) => realpathSync(mkdtempSync(join(tmpdir(), name)));

/** A factory with a fake tracker and code host, and a repo whose tests need `impl` once `red` exists. */
async function factory(o: { labels?: string[]; test?: string } = {}) {
  const root = tempDir("chk-");
  const origin = join(root, "origin");
  mkdirSync(join(origin, "auth"), { recursive: true });
  writeFileSync(join(origin, "auth/guard.ts"), "guard\n".repeat(20));
  writeFileSync(join(origin, ".gitignore"), "ignored\n");
  writeFileSync(join(origin, "server.cjs"), `require("http").createServer((q, s) => s.end()).listen(process.env.PORT)`);
  writeFileSync(
    join(origin, "factory.yml"),
    [
      "install: 'true'",
      `test: '${o.test ?? "test ! -f red || test -f impl || test -f ignored"}'`,
      `start: "'${process.execPath}' server.cjs"`,
      `port: ${await freePort()}`,
      "protected_paths: ['auth/**']",
      "ticket_modes:",
      "  default: { recipe: r }",
    ].join("\n"),
  );
  git(root, "init", "--quiet", "-b", "main", origin);
  commit(origin, "init");
  const cfg = parseFactoryConfig(`
statuses: { todo: To Do, in_progress: In Progress, done: Done }
regression_tests: true
repos:
  - { name: web, git: "git@github.com:o/web.git", jira: { project: P } }
`);
  const issue = { key: "P-1", project: "P", summary: "s", description: "d", descriptionFormat: "Markdown", status: "To Do", issueType: "Task", labels: o.labels ?? [], components: [], url: "u" };
  const tracker = {
    find: async () => ["P-1"],
    getIssue: vi.fn(async () => issue),
    transitionTo: vi.fn(async () => true),
    updateLabels: vi.fn(async () => {}),
    comment: vi.fn(async (_key: string, _markdown: string) => {}),
    attach: vi.fn(async () => {}),
  };
  const host = {
    remote: () => ({ url: origin, env: {} }),
    fileUrl: () => "link",
    createPr: vi.fn(async () => ({ number: 1, url: "pr", state: "OPEN" })),
  };
  const ctx = {
    cfg,
    env: { dataDir: join(root, "data"), workDir: join(root, "work"), dryRun: false },
    trackers: { for: () => tracker, route: () => cfg.repos[0] },
    hosts: { for: () => host },
    state: new StateStore(join(root, "state.json")),
    holds: new Map(),
  } as unknown as Ctx;
  return { origin, tracker, host, ctx, build: () => buildStage(ctx, cfg.repos[0]!, issue), verify: () => verifyStage(ctx, cfg.repos[0]!, issue) };
}

const done = { ok: true, result: "STATUS: DONE", costUsd: 0 };
const red = (dir: string) => {
  writeFileSync(join(dir, "red"), "");
  commit(dir, "test: red", "Factory-Phase: red");
};
const green = (dir: string) => {
  writeFileSync(join(dir, "impl"), "");
  commit(dir, "feat: impl");
};
const builder = (work: (dir: string) => void) =>
  vi.mocked(runClaude).mockImplementationOnce(async (_env, r) => {
    work(r.cwd);
    return done;
  });

beforeEach(() => {
  vi.mocked(runClaude).mockReset();
  for (const who of ["AUTHOR", "COMMITTER"]) {
    vi.stubEnv(`GIT_${who}_NAME`, "t");
    vi.stubEnv(`GIT_${who}_EMAIL`, "t@t");
  }
});
afterEach(() => void vi.unstubAllEnvs());

describe("the build's own checks", { timeout: 30_000 }, () => {
  const unproven: [string, RegExp, (dir: string) => void][] = [
    [
      "an implementation left uncommitted",
      /Red-green check failed: Tests fail at HEAD/,
      (dir) => {
        red(dir);
        writeFileSync(join(dir, "other"), "");
        commit(dir, "feat: half");
        writeFileSync(join(dir, "impl"), "");
      },
    ],
    [
      "an implementation git ignores",
      /Red-green check failed: Tests fail at HEAD/,
      (dir) => {
        red(dir);
        writeFileSync(join(dir, "other"), "");
        writeFileSync(join(dir, "ignored"), "");
        commit(dir, "feat: half");
      },
    ],
    [
      "an implementation on another branch",
      /red commit is the last commit/,
      (dir) => {
        red(dir);
        git(dir, "checkout", "--quiet", "-b", "other");
        green(dir);
      },
    ],
    [
      "a protected file renamed away",
      /protected paths: `auth\/guard.ts`/,
      (dir) => {
        red(dir);
        renameSync(join(dir, "auth/guard.ts"), join(dir, "moved.ts"));
        green(dir);
      },
    ],
    [
      "a protected change hidden by moving origin/main",
      /protected paths: `factory.yml`/,
      (dir) => {
        writeFileSync(join(dir, "factory.yml"), "changed");
        commit(dir, "chore: config");
        git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
        red(dir);
        green(dir);
      },
    ],
    [
      "a protected file with a name git quotes",
      /protected paths: `auth\/é.ts`/,
      (dir) => {
        red(dir);
        writeFileSync(join(dir, "auth/é.ts"), "");
        green(dir);
      },
    ],
  ];
  it.each(unproven)("block %s", async (_name, reason, work) => {
    const f = await factory();
    builder(work);
    const failure = await f.build().then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(failure).toBeInstanceOf(Blocked);
    expect((failure as Error).message).toMatch(reason);
    expect(f.host.createPr).not.toHaveBeenCalled();
  });

  it("push exactly the commits they passed, even if the tests rewrite tracked files", async () => {
    const f = await factory({ test: "echo changed > server.txt; echo changed > .gitignore; test ! -f red || test -f impl" });
    let head = "";
    builder((dir) => {
      red(dir);
      writeFileSync(join(dir, ".gitignore"), "ignored\nmore\n");
      green(dir);
      head = git(dir, "rev-parse", "HEAD").trim();
      writeFileSync(join(dir, "junk"), "");
    });
    vi.mocked(runClaude).mockResolvedValueOnce(done);
    await f.build();
    expect(git(f.origin, "rev-parse", "factory/P-1").trim()).toBe(head);
    expect(f.ctx.state.get("P-1")!.greenSha).toBe(head);
    expect(f.host.createPr).toHaveBeenCalledTimes(1);
  });

  it("also keep regression tests off protected paths", async () => {
    const f = await factory();
    vi.mocked(runClaude).mockResolvedValueOnce({ ...done, result: '```json\n{"verdicts":[{"n":1,"criterion":"c","verdict":"PASS","evidence":"e"}]}\n```' });
    builder((dir) => {
      writeFileSync(join(dir, "auth/guard.ts"), "open\n");
      commit(dir, "test: regression");
    });
    await f.verify();
    expect(runClaude).toHaveBeenCalledTimes(2);
    expect(f.host.createPr).not.toHaveBeenCalled();
  });
});

describe("GitHub.diff", () => {
  it("asks for the PR's net diff and never cuts it short", async () => {
    const bin = tempDir("gh-");
    const big = 3_000_000;
    // A stand-in `gh`: code first, then more output than a run keeps by default.
    writeFileSync(
      join(bin, "gh"),
      `#!${process.execPath}\nif (process.argv.includes("--patch")) process.exit(9);\nprocess.stdout.write("diff --git a/a.ts b/a.ts\\n--- a/a.ts\\n+++ b/a.ts\\n@@ -0,0 +1,2 @@\\n+one\\n+two\\n" + "diff --git a/z b/z\\n--- a/z\\n+++ b/z\\n@@ -0,0 +1 @@\\n+" + "z".repeat(${big}));\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    const repo = parseFactoryConfig(`
statuses: { todo: To Do, in_progress: In Progress, done: Done }
repos: [{ name: web, git: "git@github.com:o/web.git", jira: { project: P } }]
`).repos[0]!;
    const gh = new GitHub({ token: "t", reviewerToken: "t", tmpDir: bin });
    const diff = await gh.diff(repo, { number: 1, url: "u", state: "OPEN", headRefName: "h", headRefOid: "o" });
    expect(diff.length).toBeGreaterThan(big);
    expect(splitComments(diff, [{ path: "a.ts", line: 2, body: "b" }]).inline).toHaveLength(1);
  });
});

describe("recovering from a killed factory", () => {
  it("blocks an interrupted build, so it isn't stranded", async () => {
    const f = await factory({ labels: ["factory-building"] });
    f.ctx.state.step("P-1", "web", "build", "builder agent working");
    await recoverInterrupted(f.ctx);
    expect(f.tracker.comment.mock.calls[0]![1]).toMatch(/stopped during this build \(builder agent working\)[\s\S]*To Do/);
    expect(f.tracker.updateLabels).toHaveBeenCalledWith("P-1", ["factory-blocked"], ["factory-building"]);
    expect(f.ctx.state.get("P-1")!.stage).toBeUndefined();
    await recoverInterrupted(f.ctx);
    expect(f.tracker.comment).toHaveBeenCalledTimes(1);
  });

  it("sends a build whose PR was already open on to review", async () => {
    const f = await factory({ labels: ["factory-building"] });
    f.ctx.state.update("P-1", "web", { prUrl: "pr" }, { stage: "build", outcome: "PR pr" });
    f.ctx.state.step("P-1", "web", "build", "updating the ticket");
    await recoverInterrupted(f.ctx);
    expect(f.tracker.updateLabels).toHaveBeenCalledWith("P-1", ["factory-pr-open"], ["factory-building"]);
  });

  it("blocks an interrupted rebuild rather than reusing the PR of an earlier build", async () => {
    const f = await factory({ labels: ["factory-building"] });
    f.ctx.state.update("P-1", "web", { prUrl: "pr" }, { stage: "build", outcome: "PR pr" });
    f.ctx.state.update("P-1", "web", {}, { stage: "build", outcome: "started" });
    f.ctx.state.step("P-1", "web", "build", "builder agent working");
    await recoverInterrupted(f.ctx);
    expect(f.tracker.updateLabels).toHaveBeenCalledWith("P-1", ["factory-blocked"], ["factory-building"]);
  });

  it("only clears stages that run again by themselves", async () => {
    const f = await factory();
    for (const stage of ["build", "review"]) {
      f.ctx.state.step("P-1", "web", stage, "cloning"); // the build was still in its preflight
      await recoverInterrupted(f.ctx);
      expect(f.ctx.state.get("P-1")!.stage).toBeUndefined();
    }
    expect(f.tracker.comment).not.toHaveBeenCalled();
    expect(f.tracker.updateLabels).not.toHaveBeenCalled();
  });

  it("tries again if the tracker is down", async () => {
    const f = await factory({ labels: ["factory-building"] });
    f.ctx.state.step("P-1", "web", "build", "x");
    f.tracker.getIssue.mockRejectedValueOnce(new Error("down"));
    await recoverInterrupted(f.ctx);
    expect(f.ctx.state.get("P-1")!.stage).toBe("build");
    await recoverInterrupted(f.ctx);
    expect(f.tracker.updateLabels).toHaveBeenCalledTimes(1);
  });
});
