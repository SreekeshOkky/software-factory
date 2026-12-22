// What the factory checks is what it pushes and what the reviewer reads, and a
// killed factory leaves no ticket stranded.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude } from "../src/claude.js";
import { parseFactoryConfig } from "../src/config.js";
import { splitComments } from "../src/hosts/diff.js";
import { GitHub } from "../src/hosts/github/index.js";
import { recoverInterrupted, tick } from "../src/index.js";
import { buildStage } from "../src/stages/build.js";
import { Blocked, type Ctx } from "../src/stages/context.js";
import { verifyStage } from "../src/stages/verify.js";
import { StateStore } from "../src/state.js";
import { changedFiles, pushBranch, removeDir } from "../src/workspace.js";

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
    find: vi.fn(async (_queue: string): Promise<string[]> => ["P-1"]),
    getIssue: vi.fn(async () => issue),
    transitionTo: vi.fn(async () => true),
    updateLabels: vi.fn(async (_key: string, _add: string[], _remove?: string[]) => {}),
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

  const pushedChanges = (f: { origin: string }, branch = "factory/P-1") => git(f.origin, "diff", "--name-only", "main", branch).trim().split("\n");
  const TEST = "test ! -f red || test -f impl";

  it("don't push a commit the tests moved the branch to", async () => {
    const f = await factory({ test: `test ! -f move.sh || sh move.sh; ${TEST}` });
    builder((dir) => {
      red(dir);
      // Only while the factory tests a detached HEAD: put a commit that opens auth/guard.ts on the branch.
      writeFileSync(
        join(dir, "move.sh"),
        [
          "git symbolic-ref -q HEAD && exit 0",
          "c=$(git rev-parse refs/heads/factory/P-1)",
          "export GIT_INDEX_FILE=.git/other-index",
          "git read-tree $c",
          "git update-index --cacheinfo 100644,$(echo open | git hash-object -w --stdin),auth/guard.ts",
          "git update-ref refs/heads/factory/P-1 $(git commit-tree $(git write-tree) -p $c -m moved)",
          "echo moved > .git/did-move",
        ].join("\n"),
      );
      green(dir);
    });
    let moved = false;
    vi.mocked(runClaude).mockImplementationOnce(async () => {
      moved = existsSync(join(f.ctx.env.workDir, "web/P-1-build/.git/did-move"));
      return done;
    });
    await f.build();
    expect(moved).toBe(true);
    expect(pushedChanges(f)).toEqual(["impl", "move.sh", "red"]);
  });

  it("don't commit what the tests staged along with the screenshots", async () => {
    const f = await factory({ test: `test ! -f impl || { echo open > auth/guard.ts; git add auth/guard.ts; }; ${TEST}` });
    builder((dir) => {
      red(dir);
      green(dir);
    });
    vi.mocked(runClaude).mockImplementationOnce(async (_env, r) => {
      writeFileSync(join(r.cwd, "a.png"), "pixels");
      return done;
    });
    await f.build();
    expect(pushedChanges(f)).toEqual([".factory/evidence/P-1/a.png", "impl", "red"]);
  });

  const verified = { ...done, result: '```json\n{"verdicts":[{"n":1,"criterion":"c","verdict":"PASS","evidence":"e"}]}\n```' };

  it("check the regression branch that gets pushed, not the commit the agent left checked out", async () => {
    const f = await factory();
    vi.mocked(runClaude).mockResolvedValueOnce(verified);
    builder((dir) => {
      writeFileSync(join(dir, "spec"), "");
      commit(dir, "test: regression");
      const harmless = git(dir, "rev-parse", "HEAD").trim();
      writeFileSync(join(dir, "auth/guard.ts"), "open\n");
      commit(dir, "test: more");
      git(dir, "checkout", "--quiet", harmless);
    });
    await f.verify();
    expect(runClaude).toHaveBeenCalledTimes(2);
    expect(f.host.createPr).not.toHaveBeenCalled();
  });

  it("don't count uncommitted files for regression tests, and still open a sound PR", async () => {
    for (const [test, prs] of [["test ! -f spec || test -f helper", 0], ["true", 1]] as const) {
      const f = await factory({ test });
      vi.mocked(runClaude).mockResolvedValueOnce(verified);
      builder((dir) => {
        writeFileSync(join(dir, "spec"), "");
        commit(dir, "test: regression");
        writeFileSync(join(dir, "helper"), "");
      });
      await f.verify();
      expect(f.host.createPr).toHaveBeenCalledTimes(prs);
      if (prs) expect(pushedChanges(f, "factory/P-1-regression")).toEqual(["spec"]);
    }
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

describe("changedFiles", () => {
  it("lists every file of a change larger than a run's default output", async () => {
    const { origin } = await factory();
    const base = git(origin, "rev-parse", "HEAD").trim();
    // Built from an index, without 9,500 files on disk.
    const blob = execFileSync("git", ["-C", origin, "hash-object", "-w", "--stdin"], { input: "x" }).toString().trim();
    const names = ["auth/guard.ts", ...Array.from({ length: 9_500 }, (_, i) => `z/${"n".repeat(230)}${i}`)];
    execFileSync("git", ["-C", origin, "update-index", "--add", "--index-info"], { input: names.map((n) => `100644 ${blob}\t${n}\n`).join("") });
    git(origin, "commit", "--quiet", "-m", "big");
    const files = await changedFiles(origin, base);
    expect(files).toHaveLength(names.length);
    expect(files).toContain("auth/guard.ts");
  }, 30_000);
});

describe("pushBranch", () => {
  const setup = async () => {
    const { origin } = await factory();
    const dir = join(tempDir("push-"), "clone");
    execFileSync("git", ["clone", "--quiet", origin, dir]);
    git(dir, "checkout", "--quiet", "-b", "factory/P-1");
    green(dir);
    const add = (path: string) => {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), "x");
    };
    const push = (sha: string) => pushBranch(dir, { url: origin, env: {} }, "factory/P-1", sha, ".factory/evidence/P-1");
    const branches = () => git(origin, "branch", "--list", "factory/*").trim();
    return { dir, add, push, branches, head: () => git(dir, "rev-parse", "HEAD").trim() };
  };

  it("pushes the verified commit, alone or with screenshots on top", async () => {
    const s = await setup();
    const sha = s.head();
    await s.push(sha);
    s.add(".factory/evidence/P-1/a.png");
    commit(s.dir, "docs: shots");
    await s.push(sha);
    expect(s.branches()).toBe("factory/P-1");
  });

  it("refuses anything else", async () => {
    const s = await setup();
    const sha = s.head();
    s.add(".factory/evidence/P-1/a.png");
    s.add(".factory/evidence/P-10/a.png");
    commit(s.dir, "docs: shots and more");
    await expect(s.push(sha)).rejects.toThrow(/refusing to push[\s\S]*P-10/);
    git(s.dir, "reset", "--hard", "--quiet", sha);
    for (const n of ["1", "2"]) {
      s.add(`.factory/evidence/P-1/${n}.png`);
      commit(s.dir, "docs: shots");
    }
    await expect(s.push(sha)).rejects.toThrow("refusing to push");
    expect(s.branches()).toBe("");
  });
});

describe("removeDir", () => {
  it("deletes read-only directories, as a Go module cache has", async () => {
    const dir = join(tempDir("ro-"), "work");
    mkdirSync(join(dir, "mod/pkg"), { recursive: true });
    writeFileSync(join(dir, "mod/pkg/a.go"), "");
    chmodSync(join(dir, "mod/pkg"), 0o555);
    chmodSync(join(dir, "mod"), 0o555);
    await removeDir(dir);
    expect(existsSync(dir)).toBe(false);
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

describe("blocking while the tracker is down", { timeout: 30_000 }, () => {
  const failingBuild = async () => {
    const f = await factory({ labels: ["factory-building"] });
    f.tracker.find.mockImplementation(async (queue) => (queue === "toBuild" ? ["P-1"] : []));
    return f;
  };
  const blockedLabels = ["P-1", ["factory-blocked"], ["factory-building"]];

  it("sets the labels once the tracker is back, with the original reason, also after a restart", async () => {
    const f = await failingBuild();
    vi.mocked(runClaude).mockImplementationOnce(async () => {
      f.tracker.updateLabels.mockRejectedValue(new Error("down"));
      return { ...done, result: "STATUS: BLOCKED - needs a key" };
    });
    await tick(f.ctx);
    // Still down: the queue still lists the ticket, but no agent runs and nothing is posted.
    f.tracker.comment.mockClear();
    await tick(f.ctx);
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(f.tracker.comment).not.toHaveBeenCalled();

    f.tracker.updateLabels.mockReset();
    f.tracker.find.mockResolvedValue([]);
    f.ctx.state = new StateStore(join(f.origin, "../state.json"));
    await tick(f.ctx);
    await tick(f.ctx);
    expect(f.tracker.updateLabels.mock.calls).toEqual([blockedLabels]);
    expect(f.tracker.comment).toHaveBeenCalledTimes(1);
    expect(f.tracker.comment.mock.calls[0]![1]).toContain("needs a key");
    expect(f.ctx.state.get("P-1")!.history.filter((h) => h.outcome === "blocked")).toHaveLength(1);
  });

  it("marks an opened PR as open in the same step as the block", async () => {
    const f = await failingBuild();
    f.tracker.attach.mockRejectedValue(new Error("413 too large"));
    builder((dir) => {
      red(dir);
      green(dir);
    });
    vi.mocked(runClaude).mockResolvedValueOnce(done);
    await tick(f.ctx);
    expect(f.host.createPr).toHaveBeenCalledTimes(1);
    expect(f.tracker.updateLabels).toHaveBeenLastCalledWith("P-1", ["factory-pr-open", "factory-blocked"], ["factory-building"]);
  });

  it("sets the labels once when only the comment fails, and lets a human unblock the ticket", async () => {
    const f = await failingBuild();
    vi.mocked(runClaude).mockImplementation(async () => {
      f.tracker.comment.mockRejectedValue(new Error("down"));
      return { ...done, result: "STATUS: BLOCKED - x" };
    });
    await tick(f.ctx);
    f.tracker.find.mockResolvedValue([]);
    await tick(f.ctx);
    expect(f.tracker.updateLabels.mock.calls.filter(([, add]) => add.includes("factory-blocked"))).toHaveLength(1);
    f.tracker.comment.mockResolvedValue(undefined);
    f.tracker.find.mockImplementation(async (queue) => (queue === "toBuild" ? ["P-1"] : []));
    await tick(f.ctx);
    expect(runClaude).toHaveBeenCalledTimes(2);
  });

  it("doesn't repeat itself when recovery can't set the labels", async () => {
    const f = await factory({ labels: ["factory-building"] });
    f.tracker.find.mockResolvedValue([]);
    f.ctx.state.step("P-1", "web", "build", "x");
    f.tracker.updateLabels.mockRejectedValue(new Error("down"));
    for (let i = 0; i < 3; i++) {
      await recoverInterrupted(f.ctx);
      await tick(f.ctx);
    }
    expect(f.tracker.comment).not.toHaveBeenCalled();
    f.tracker.updateLabels.mockReset();
    await tick(f.ctx);
    expect(f.tracker.updateLabels.mock.calls).toEqual([blockedLabels]);
    expect(f.tracker.comment).toHaveBeenCalledTimes(1);
  });
});

describe("stopping", () => {
  it.each(["toClose", "toVerify", "toReview"])("starts no other ticket of %s after the current one", async (queue) => {
    // A fresh module: a requested stop can't be taken back.
    vi.resetModules();
    const { requestStop, tick } = await import("../src/index.js");
    const f = await factory();
    f.tracker.find.mockImplementation(async (q) => (q === queue ? ["P-1", "P-2", "P-3"] : []));
    Object.assign(f.ctx.trackers, { route: () => undefined });
    const started: string[] = [];
    Object.assign(f.tracker, {
      getIssue: async (key: string) => {
        started.push(key);
        requestStop();
        return { key };
      },
    });
    await tick(f.ctx);
    expect(started).toEqual(["P-1"]);
  });
});
