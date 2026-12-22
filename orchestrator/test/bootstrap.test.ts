import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude, type ClaudeRun } from "../src/claude.js";
import { LABELS, parseFactoryConfig } from "../src/config.js";
import { addsFactoryYml, reviewPrompt } from "../src/prompts.js";
import { PreflightFailed } from "../src/preflight.js";
import { bootstrapViolations, withoutTestUsers } from "../src/repo.js";
import { UnsafePath } from "../src/safe-fs.js";
import { bootstrapStage } from "../src/stages/bootstrap.js";
import { buildStage } from "../src/stages/build.js";
import { Blocked, type Ctx } from "../src/stages/context.js";
import { specStage } from "../src/stages/spec.js";
import { StateStore } from "../src/state.js";
import type { Issue } from "../src/trackers/index.js";

vi.mock("../src/claude.js", async (original) => ({ ...(await original<typeof import("../src/claude.js")>()), runClaude: vi.fn() }));

const cfg = parseFactoryConfig(`
statuses: { todo: To Do, in_progress: In Progress, review: In Review, done: Done }
spec_review: required
repos: [{ name: web, git: "git@github.com:o/w.git", jira: { project: P } }]
`);
const repo = cfg.repos[0]!;

const issue = (labels: string[] = [LABELS.bootstrap, LABELS.specOk]): Issue => ({
  key: "P-1",
  project: "P",
  summary: "Set up the framework",
  description: "Stack: Node. 1. The home page shows Acme.",
  descriptionFormat: "Markdown",
  status: "To Do",
  issueType: "Task",
  labels,
  components: [],
  url: "https://x/browse/P-1",
});

const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd }).toString();

// Random, so a listener left by another run can't make the start check pass.
const PORT = 20_000 + Math.floor(Math.random() * 20_000);
const project: Record<string, string> = {
  "factory.yml": [
    "install: node -e 0",
    "test: node test.js",
    "start: node server.js",
    `port: ${PORT}`,
    "ticket_modes:",
    "  default: { recipe: r }",
  ].join("\n"),
  "CLAUDE.md": "# Acme",
  "docs/app-navigation.md": "# Nav\n## Test users\n| admin | a@b.c | hunter2 |\n## Routes\n| / | home |",
  "test.js": "process.exit(0)",
  "server.js": `require("http").createServer((q, r) => r.end("Acme")).listen(${PORT}, "127.0.0.1")`,
};

/** A bare origin with only a README, a fresh clone of it, and fakes for the tracker and host. */
function setup(opts: { onboarded?: boolean; dryRun?: boolean } = {}) {
  // Canonical, as the factory makes WORK_DIR at startup: macOS tmpdir is a symlink.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "boot-")));
  const origin = join(root, "origin.git");
  const dir = join(root, "work", "P-1-build");
  sh(root, "init", "--quiet", "--bare", "-b", "main", origin);
  sh(root, "clone", "--quiet", origin, dir);
  writeFileSync(join(dir, "README.md"), "new");
  for (const [path, text] of opts.onboarded ? Object.entries(project) : []) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  sh(dir, "add", ".");
  sh(dir, "commit", "--quiet", "-m", "init");
  sh(dir, "push", "--quiet", "origin", "HEAD:main");
  sh(dir, "fetch", "--quiet");
  // The factory sets the commit identity in the container.
  sh(dir, "config", "user.name", "t");
  sh(dir, "config", "user.email", "t@t");

  const tracker = {
    updateLabels: vi.fn(async () => {}),
    transitionTo: vi.fn(async () => true),
    comment: vi.fn(async () => {}),
    attach: vi.fn(async () => {}),
    find: vi.fn(async () => ["P-1"]),
    getIssue: vi.fn(async () => issue()),
  };
  const host = {
    remote: () => ({ url: origin, env: {} }),
    fileUrl: () => "https://x/img",
    createPr: vi.fn(async (_repo: unknown, _pr: { body: string }) => ({ number: 7, url: "https://x/pr/7" })),
  };
  const ctx = {
    cfg,
    env: { dataDir: join(root, "data"), workDir: join(root, "work"), dryRun: opts.dryRun ?? false },
    state: new StateStore(join(root, "state.json")),
    trackers: { for: () => tracker, route: () => repo },
    hosts: { for: () => host },
    holds: new Map(),
  } as unknown as Ctx;
  const evidence = join(root, "evidence");
  mkdirSync(evidence);
  return { ctx, dir, evidence, origin, tracker, host };
}

/** Fakes the agents: the bootstrapper commits `files`; the evidence agent leaves `shots` behind. */
function agents(
  files: Record<string, string>,
  extra?: (dir: string) => void,
  shots?: (dir: string) => void,
  opts: { after?: (dir: string) => void; evidenceOk?: boolean } = {},
) {
  const runs: ClaudeRun[] = [];
  vi.mocked(runClaude).mockImplementation(async (_env, r) => {
    runs.push(r);
    if (r.agent !== "project-bootstrapper") {
      shots?.(r.cwd);
      return { ok: opts.evidenceOk ?? true, result: "none", subtype: opts.evidenceOk === false ? "error_max_turns" : "success" };
    }
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(r.cwd, path)), { recursive: true });
      writeFileSync(join(r.cwd, path), text);
    }
    extra?.(r.cwd);
    sh(r.cwd, "add", "-A");
    sh(r.cwd, "commit", "--quiet", "-m", "feat: scaffold");
    opts.after?.(r.cwd);
    return { ok: true, result: "## Summary\nScaffolded.\n\nSTATUS: DONE" };
  });
  return runs;
}

beforeEach(() => void vi.mocked(runClaude).mockReset());

// These run the project's commands through a login shell, which is slow to start.
const SLOW = { timeout: 60_000 };

describe("bootstrapStage", SLOW, () => {
  it("pushes a checked project and opens a PR, giving the evidence agent no test users", async () => {
    const t = setup();
    const runs = agents(project);
    await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);

    expect(sh(t.origin, "ls-tree", "--name-only", "factory/P-1")).toContain("factory.yml");
    expect(t.host.createPr.mock.calls[0]![1].body).toContain("Project setup (checked by the factory)");
    expect(t.tracker.updateLabels).toHaveBeenLastCalledWith("P-1", [LABELS.prOpen], [LABELS.building]);
    const evidence = runs.find((r) => r.agent === "evidence-capture")!;
    expect(evidence.prompt).toContain("| / | home |");
    expect(evidence.prompt).not.toContain("hunter2");
  });

  const fails = async (files: Record<string, string>, reason: RegExp, extra?: (dir: string) => void, after?: (dir: string) => void) => {
    const t = setup();
    agents(files, extra, undefined, { after });
    const run = bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    await expect(run).rejects.toThrow(reason);
    await expect(run).rejects.toSatisfy((e) => e instanceof Blocked || e instanceof UnsafePath);
    expect(t.host.createPr).not.toHaveBeenCalled();
    // Nothing is pushed before the checks pass.
    expect(sh(t.origin, "branch", "--list", "factory/P-1")).toBe("");
  };

  it("blocks a project without factory.yml", async () => {
    const { "factory.yml": _, ...rest } = project;
    await fails(rest, /no `factory\.yml`/);
  });
  it("blocks nested git repositories, whose files the push would lose", async () => {
    await fails(project, /nested git repositories or submodules: `web`/, (dir) => {
      mkdirSync(join(dir, "web"));
      writeFileSync(join(dir, "web/app.js"), "x");
      sh(join(dir, "web"), "init", "--quiet", "-b", "main");
      sh(join(dir, "web"), "add", ".");
      sh(join(dir, "web"), "commit", "--quiet", "-m", "inner");
    });
  });
  it("ends an earlier build hold once the new project checks out", async () => {
    const t = setup();
    agents(project);
    t.ctx.holds.set("web", { retryAt: Date.now() + 3_600_000, reported: true, failures: 2 });
    await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    expect(t.ctx.holds.has("web")).toBe(false);
  });
  it("blocks env files", async () => {
    await fails({ ...project, ".env.example": "X=" }, /env files/);
  });
  it("blocks a project whose tests fail", async () => {
    await fails({ ...project, "test.js": "process.exit(1)" }, /doesn't install, test and start/);
  });
  it("doesn't let an uncommitted file make the checks pass", async () => {
    const { "test.js": _, ...rest } = project;
    const yml = project["factory.yml"]!.replace("test.js", "left-behind.js");
    // Ignored, so the fake agent's commit leaves it out, though it would pass in the agent's own tree.
    await fails({ ...rest, "factory.yml": yml, ".gitignore": "left-behind.js", "left-behind.js": "process.exit(0)" }, /doesn't install, test and start/);
  });
  it("blocks a symlinked navigation doc without reading what it points at", async () => {
    const { "docs/app-navigation.md": _, ...rest } = project;
    await fails(rest, /refusing to use `docs\/app-navigation\.md`/, (dir) => {
      writeFileSync(join(dir, "..", "secret"), "TOKEN=abc");
      mkdirSync(join(dir, "docs"), { recursive: true });
      symlinkSync(join(dir, "..", "secret"), join(dir, "docs/app-navigation.md"));
    });
  });
  it("commits and attaches real screenshots, and names a refused one", async () => {
    const t = setup();
    agents(project, undefined, (dir) => {
      writeFileSync(join(dir, "ac-1.png"), "png");
      writeFileSync(join(dir, "..", "secret"), "TOKEN=abc");
      symlinkSync(join(dir, "..", "secret"), join(dir, "ac-2.png"));
    });
    await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    expect(sh(t.origin, "ls-tree", "-r", "--name-only", "factory/P-1")).toContain(".factory/evidence/P-1/ac-1.png");
    expect(sh(t.origin, "ls-tree", "-r", "--name-only", "factory/P-1")).not.toContain("ac-2.png");
    expect(t.host.createPr.mock.calls[0]![1].body).toContain("refused 1 file(s)");
  });
});

describe("new-project routing", SLOW, () => {
  it("spec stage passes a bootstrap ticket without running an agent", async () => {
    const t = setup();
    await specStage(t.ctx, repo, issue([LABELS.bootstrap]));
    expect(t.tracker.updateLabels).toHaveBeenCalledWith("P-1", [LABELS.specOk], [LABELS.specNeedsWork]);
    expect(runClaude).not.toHaveBeenCalled();
  });
  it("blocks other tickets on a repo that isn't onboarded, naming the label", async () => {
    const t = setup();
    await expect(specStage(t.ctx, repo, issue([]))).rejects.toThrow(LABELS.bootstrap);
  });
  it("build sends a bootstrap ticket to the bootstrap agent", async () => {
    const t = setup();
    const runs = agents(project);
    await buildStage(t.ctx, repo, issue());
    expect(runs[0]!.agent).toBe("project-bootstrapper");
  });
  it("tells the reviewer about a new project only when the PR adds factory.yml", () => {
    expect(reviewPrompt(issue(), "d", "u", true)).toContain("new project");
    // The label stays on the ticket after the setup PR merges; a rebuild is a normal PR.
    expect(reviewPrompt(issue(), "d", "u", false)).not.toContain("new project");
    const added = "diff --git a/factory.yml b/factory.yml\nnew file mode 100644\n--- /dev/null\n+++ b/factory.yml\n";
    expect(addsFactoryYml(added)).toBe(true);
    expect(addsFactoryYml(added.replace("new file mode 100644\n--- /dev/null", "index 1..2 100644\n--- a/factory.yml"))).toBe(false);
  });
  it("holds builds instead of blocking when the repo has no commits yet", async () => {
    const t = setup();
    const empty = join(t.dir, "..", "empty.git");
    sh(t.dir, "init", "--quiet", "--bare", "-b", "main", empty);
    t.host.remote = () => ({ url: empty, env: {} });
    const run = specStage(t.ctx, repo, issue([LABELS.bootstrap]));
    await expect(run).rejects.toBeInstanceOf(PreflightFailed);
    await expect(run).rejects.toThrow("Add a first commit");
  });
});

describe("bootstrap helpers", () => {
  it("allows factory.yml but no env files", () => {
    expect(bootstrapViolations(["factory.yml", "src/a.js", ".env", "api/.env.local"])).toEqual([".env", "api/.env.local"]);
  });
  it.each([
    ["sub-sections", "# N\n## Test users\nsecret\n### Admin\nsecret\n## Routes\nkeep"],
    ["a nested sub-section that matches too", "# N\n## Test users\nsecret\n### Local test users\nsecret\n### Admin\nsecret\n## Routes\nkeep"],
    ["CRLF line endings", "# N\r\n## Test users\r\nsecret\r\n## Routes\r\nkeep"],
    ["a comment in a code block", "# N\n## Test users\n```sh\n# seed\nsecret\n```\n## Routes\nkeep"],
    ["another name for it", "# N\n## Test accounts\nsecret\n## Routes\nkeep"],
    ["a setext heading", "# N\nTest users\n----------\nsecret\n## Routes\nkeep"],
    ["a bold line", "# N\n**Test users**\nsecret\n## Routes\nkeep"],
    ["a credentials heading", "# N\n## Demo credentials\nsecret\n## Routes\nkeep"],
  ])("drops the test accounts section, with %s", (_, nav) => {
    const out = withoutTestUsers(nav);
    expect(out).not.toContain("secret");
    expect(out).toContain("## Routes");
    expect(out).toContain("keep");
  });
  it("keeps everything when there is no such section", () => {
    const nav = "# N\n## Routes\n| / | home |\n```\n# not a heading\n```\n";
    expect(withoutTestUsers(nav)).toBe(nav);
  });
});

describe("what the bootstrap checks catch", SLOW, () => {
  const blocked = async (files: Record<string, string>, reason: RegExp, extra?: (dir: string) => void, after?: (dir: string) => void) => {
    const t = setup();
    agents(files, extra, undefined, { after });
    await expect(bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence)).rejects.toThrow(reason);
    expect(sh(t.origin, "branch", "--list", "factory/P-1")).toBe("");
  };

  it("blocks when install fails", async () => {
    await blocked({ ...project, "factory.yml": project["factory.yml"]!.replace("node -e 0", "node -e 'process.exit(3)'") }, /doesn't install, test and start/);
  });
  it("blocks when check fails", async () => {
    await blocked({ ...project, "factory.yml": project["factory.yml"]!.replace("test:", "check: node -e 'process.exit(1)'\ntest:") }, /doesn't install, test and start/);
  });
  it("blocks a missing CLAUDE.md or navigation doc", async () => {
    const { "CLAUDE.md": _a, ...noClaude } = project;
    await blocked(noClaude, /no `CLAUDE\.md`/);
    const { "docs/app-navigation.md": _b, ...noNav } = project;
    await blocked(noNav, /no `docs\/app-navigation\.md`/);
  });
  it("blocks an invalid factory.yml with a Blocked error", async () => {
    await blocked({ ...project, "factory.yml": "install: 1" }, /`factory\.yml` is invalid/);
  });
  it("proves the committed tree, not the agent's working tree", async () => {
    // Committed failing; fixed afterwards without committing.
    await blocked({ ...project, "test.js": "process.exit(1)" }, /doesn't install, test and start/, undefined, (dir) => writeFileSync(join(dir, "test.js"), "process.exit(0)"));
  });
  it("checks the branch that gets pushed, even if the agent switched away", async () => {
    await blocked({ ...project, "test.js": "process.exit(1)" }, /doesn't install, test and start/, undefined, (dir) => {
      sh(dir, "checkout", "--quiet", "-b", "elsewhere");
      writeFileSync(join(dir, "test.js"), "process.exit(0)");
      sh(dir, "commit", "--quiet", "-am", "fix on another branch");
    });
  });
  it("blocks an env file even if a later commit deleted it", async () => {
    await blocked(project, /touch env files: `\.env`/, (dir) => writeFileSync(join(dir, ".env"), "X=1"), (dir) => {
      sh(dir, "rm", "--quiet", ".env");
      sh(dir, "commit", "--quiet", "-m", "chore: drop env");
    });
  });
  it("blocks when the agent made no commits", async () => {
    const t = setup();
    vi.mocked(runClaude).mockResolvedValue({ ok: true, result: "STATUS: DONE" });
    await expect(bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence)).rejects.toThrow("made no commits");
  });
  it("blocks on the agent's own BLOCKED, naming its reason", async () => {
    const t = setup();
    vi.mocked(runClaude).mockResolvedValue({ ok: true, result: "STATUS: BLOCKED needs a Go toolchain" });
    await expect(bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence)).rejects.toThrow("needs a Go toolchain");
  });
  it("says when the agent ran out of turns", async () => {
    const t = setup();
    vi.mocked(runClaude).mockResolvedValue({ ok: false, result: "", subtype: "error_max_turns" });
    await expect(bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence)).rejects.toThrow(/ran out of turns.*max_turns\.build/);
  });
});

describe("what a bootstrap build tells people", SLOW, () => {
  it("moves the ticket, warns the reviewer and attaches the agent's summary", async () => {
    const t = setup();
    agents(project);
    await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    expect(t.tracker.updateLabels).toHaveBeenCalledWith("P-1", [LABELS.building]);
    expect(t.tracker.transitionTo).toHaveBeenCalledWith("P-1", "In Progress");
    expect(t.tracker.transitionTo).toHaveBeenCalledWith("P-1", "In Review");
    const body = t.host.createPr.mock.calls[0]![1].body;
    expect(body).toContain("Review before merging");
    expect(body).toContain("Scaffolded.");
    const comment = t.tracker.comment.mock.calls.at(-1)![1] as string;
    expect(comment).toContain("PR opened");
    expect(comment).toContain("installs, tests and starts");
    expect(comment).toContain("Review before merging");
    expect(t.ctx.state.get("P-1")?.costUsd).toBeDefined();
  });
  it("pushes nothing in a dry run", async () => {
    const t = setup({ dryRun: true });
    agents(project);
    await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    expect(sh(t.origin, "branch", "--list", "factory/P-1")).toBe("");
    expect(t.host.createPr).toHaveBeenCalled();
  });
  it("says so when the screenshot agent didn't finish", async () => {
    const t = setup();
    agents(project, undefined, undefined, { evidenceOk: false });
    await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    expect(t.host.createPr.mock.calls[0]![1].body).toContain("Screenshot capture failed");
    expect(t.tracker.comment.mock.calls.at(-1)![1]).toContain("Screenshot capture failed");
  });
  it("says so when the ticket has no transition to In Review", async () => {
    const t = setup();
    agents(project);
    t.tracker.transitionTo.mockImplementation(async (_k: string, status: string) => status !== "In Review");
    await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    expect(t.tracker.comment.mock.calls.at(-1)![1]).toContain("Couldn't move this ticket to In Review");
  });
  it("keeps an opened PR reviewable if the ticket update fails, and says not to rebuild", async () => {
    const t = setup();
    agents(project);
    t.tracker.attach.mockRejectedValue(new Error("413 too large"));
    const failure = await bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Blocked);
    expect((failure as Blocked).message).toMatch(/https:\/\/x\/pr\/7.*413 too large[\s\S]*Don't rebuild/);
    // Set together with `factory-blocked`: see build-checks.test.ts for the whole block.
    expect((failure as Blocked).addLabels).toEqual([LABELS.prOpen]);
  });
});

describe("routing guards", SLOW, () => {
  it("an unlabelled ticket on a repo that isn't onboarded is blocked, and no agent runs", async () => {
    const t = setup();
    agents(project);
    await expect(buildStage(t.ctx, repo, issue([LABELS.specOk]))).rejects.toBeInstanceOf(Blocked);
    expect(runClaude).not.toHaveBeenCalled();
  });
  it("the label does nothing for build once the repo has factory.yml", async () => {
    const t = setup({ onboarded: true });
    vi.mocked(runClaude).mockResolvedValue({ ok: true, result: "STATUS: BLOCKED stop here" });
    await expect(buildStage(t.ctx, repo, issue())).rejects.toThrow("The builder stopped");
    expect(vi.mocked(runClaude).mock.calls[0]![1].agent).toBe("ticket-builder");
  });
  it("nor for spec review: the reviewer runs and no skip comment is posted", async () => {
    const t = setup({ onboarded: true });
    vi.mocked(runClaude).mockResolvedValue({ ok: true, result: "no verdict" });
    await expect(specStage(t.ctx, repo, issue([LABELS.bootstrap]))).rejects.toThrow("didn't return a verdict");
    expect(vi.mocked(runClaude).mock.calls[0]![1].agent).toBe("ticket-spec-reviewer");
    expect(t.tracker.comment).not.toHaveBeenCalled();
  });
  it("a skipped spec review is said on the ticket and remembered", async () => {
    const t = setup();
    await specStage(t.ctx, repo, issue([LABELS.bootstrap]));
    expect(t.tracker.comment.mock.calls[0]![1]).toContain("Spec review skipped");
    expect(t.ctx.state.get("P-1")?.specHash).toBeDefined();
  });
});
