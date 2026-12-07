import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude, type ClaudeRun } from "../src/claude.js";
import { LABELS, parseFactoryConfig } from "../src/config.js";
import { reviewPrompt } from "../src/prompts.js";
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

const PORT = 4879;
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
function setup() {
  // Canonical, as the factory makes WORK_DIR at startup: macOS tmpdir is a symlink.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "boot-")));
  const origin = join(root, "origin.git");
  const dir = join(root, "work", "P-1-build");
  sh(root, "init", "--quiet", "--bare", "-b", "main", origin);
  sh(root, "clone", "--quiet", origin, dir);
  writeFileSync(join(dir, "README.md"), "new");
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
  };
  const host = {
    remote: () => ({ url: origin, env: {} }),
    fileUrl: () => "https://x/img",
    createPr: vi.fn(async (_repo: unknown, _pr: { body: string }) => ({ number: 7, url: "https://x/pr/7" })),
  };
  const ctx = {
    cfg,
    env: { dataDir: join(root, "data"), workDir: join(root, "work"), dryRun: false },
    state: new StateStore(join(root, "state.json")),
    trackers: { for: () => tracker },
    hosts: { for: () => host },
    holds: new Map(),
  } as unknown as Ctx;
  const evidence = join(root, "evidence");
  mkdirSync(evidence);
  return { ctx, dir, evidence, origin, tracker, host };
}

/** Fakes the agents: the bootstrapper commits `files`; the evidence agent leaves `shots` behind. */
function agents(files: Record<string, string>, extra?: (dir: string) => void, shots?: (dir: string) => void) {
  const runs: ClaudeRun[] = [];
  vi.mocked(runClaude).mockImplementation(async (_env, r) => {
    runs.push(r);
    if (r.agent !== "project-bootstrapper") {
      shots?.(r.cwd);
      return { ok: true, result: "none" };
    }
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(r.cwd, path)), { recursive: true });
      writeFileSync(join(r.cwd, path), text);
    }
    extra?.(r.cwd);
    sh(r.cwd, "add", "-A");
    sh(r.cwd, "commit", "--quiet", "-m", "feat: scaffold");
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

  const fails = async (files: Record<string, string>, reason: RegExp, extra?: (dir: string) => void) => {
    const t = setup();
    agents(files, extra);
    const run = bootstrapStage(t.ctx, repo, issue(), t.dir, t.evidence);
    await expect(run).rejects.toThrow(reason);
    await expect(run).rejects.toSatisfy((e) => e instanceof Blocked || e instanceof UnsafePath);
    expect(t.host.createPr).not.toHaveBeenCalled();
  };

  it("blocks a project without factory.yml", async () => {
    const { "factory.yml": _, ...rest } = project;
    await fails(rest, /no `factory\.yml`/);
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
  it("tells the reviewer what to check", () => {
    expect(reviewPrompt(issue(), "d", "u")).toContain("new project");
    expect(reviewPrompt(issue([]), "d", "u")).not.toContain("new project");
  });
});

describe("bootstrap helpers", () => {
  it("allows factory.yml but no env files", () => {
    expect(bootstrapViolations(["factory.yml", "src/a.js", ".env", "api/.env.local"])).toEqual([".env", "api/.env.local"]);
  });
  it("drops the Test users section, subsections included", () => {
    const out = withoutTestUsers("# N\n## Test users\nsecret1\n### Admin\nsecret2\n## Routes\nkeep");
    expect(out).toBe("# N\n## Routes\nkeep");
  });
});
