import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  const passing = { install: async () => {}, test: async () => ({ code: 0, output: "" }) };

  it("passes when install and tests succeed", async () => {
    await expect(preflight(passing)).resolves.toBeUndefined();
  });
  it("reports failing tests with their output", async () => {
    const p = preflight({ ...passing, test: async () => ({ code: 2, output: "ECONNREFUSED factory-db:5432" }) });
    await expect(p).rejects.toThrow(PreflightFailed);
    await expect(p).rejects.toThrow(/exited with code 2[\s\S]*ECONNREFUSED/);
  });
  it("fails a timed-out run even if it exited 0", async () => {
    await expect(preflight({ ...passing, test: async () => ({ code: 0, output: "", timedOut: true }) })).rejects.toThrow(/timed out/);
  });
  it("reports a failed install and skips the tests", async () => {
    const test = vi.fn(passing.test);
    const p = preflight({ install: async () => Promise.reject(new Error("install failed: ENOTFOUND")), test });
    await expect(p).rejects.toThrow(PreflightFailed);
    await expect(p).rejects.toThrow("ENOTFOUND");
    expect(test).not.toHaveBeenCalled();
  });
});

describe("exec timeouts", () => {
  it("flags a run killed by its timeout", async () => {
    expect(await run("sleep", ["5"], { timeoutMs: 50 })).toMatchObject({ timedOut: true, code: 1 });
    expect(await run("false", [], { timeoutMs: 5000 })).toMatchObject({ timedOut: false, code: 1 });
  });
});

/** A factory with a fake tracker and a local git repo whose tests pass only while `marker` exists. */
function factory() {
  const root = mkdtempSync(join(tmpdir(), "pf-"));
  const origin = join(root, "origin");
  const marker = join(root, "backend-up");
  mkdirSync(origin);
  writeFileSync(
    join(origin, "factory.yml"),
    [`install: "true"`, `test: "test -f '${marker}' || { echo backend unreachable; exit 1; }"`, `start: "true"`, "port: 4321", "ticket_modes:", "  default: { recipe: r }"].join("\n"),
  );
  const g = (...args: string[]) => execFileSync("git", ["-C", origin, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
  g("init", "--quiet", "-b", "main");
  g("add", ".");
  g("commit", "--quiet", "-m", "init");

  const cfg = parseFactoryConfig(`
statuses: { todo: To Do, in_progress: In Progress, done: Done }
preflight_retry_seconds: 600
repos:
  - { name: web, git: git@github.com:o/web.git, jira: { project: P } }
`);
  const tracker = {
    find: vi.fn(async (queue: string) => (queue === "toBuild" ? ["P-1"] : [])),
    getIssue: async (key: string) => ({ key, project: "P", summary: "s", description: "d", descriptionFormat: "Markdown", status: "To Do", issueType: "Task", labels: [], components: [], url: "u" }),
    transitionTo: vi.fn(async () => true),
    updateLabels: vi.fn(async () => {}),
    comment: vi.fn(async (_key: string, _markdown: string) => {}),
  };
  const ctx = {
    cfg,
    env: { dataDir: root, workDir: join(root, "work"), dryRun: false },
    trackers: { for: () => tracker, route: () => cfg.repos[0] },
    hosts: { for: () => ({ remote: () => ({ url: origin, env: {} }) }) },
    state: new StateStore(join(root, "state.json")),
    holds: new Map(),
  } as unknown as Ctx;
  const buildQueries = () => tracker.find.mock.calls.filter(([q]) => q === "toBuild").length;
  const expireHold = () => (ctx.holds.get("web")!.retryAt = 0);
  return { ctx, tracker, buildQueries, expireHold, backend: (up: boolean) => (up ? writeFileSync(marker, "") : rmSync(marker, { force: true })) };
}

describe("tick with a failing preflight", () => {
  beforeEach(() => vi.mocked(runClaude).mockClear());

  it("leaves the ticket queued, runs no agent and holds the repo's builds", async () => {
    const f = factory();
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
    const f = factory();
    await tick(f.ctx);
    f.expireHold();
    await tick(f.ctx);
    expect(f.buildQueries()).toBe(2);
    expect(f.tracker.comment).toHaveBeenCalledTimes(1);
    expect(f.ctx.state.get("P-1")!.history).toHaveLength(1);
    expect(f.ctx.holds.get("web")!.retryAt).toBeGreaterThan(Date.now());
  });

  it("comments on the next retry if the first comment failed", async () => {
    const f = factory();
    f.tracker.comment.mockRejectedValueOnce(new Error("tracker down"));
    await tick(f.ctx);
    f.expireHold();
    await tick(f.ctx);
    f.expireHold();
    await tick(f.ctx);
    expect(f.tracker.comment).toHaveBeenCalledTimes(2);
  });

  it("builds once the base branch passes, and reports a later outage afresh", async () => {
    const f = factory();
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
});
