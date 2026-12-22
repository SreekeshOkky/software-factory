// To Do -> preflight -> In Progress -> (red, green, evidence) -> PR -> In Review.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { runClaude } from "../claude.js";
import { LABELS, type RepoEntry } from "../config.js";
import type { Issue } from "../trackers/index.js";
import { log } from "../log.js";
import { holdOnError, preflight } from "../preflight.js";
import { buildPrompt } from "../prompts.js";
import { agentStatus, checkRedGreen, toTestRun } from "../redgreen.js";
import { loadRepoFactoryYml, protectedViolations, selectMode } from "../repo.js";
import { readWorkspaceText } from "../safe-fs.js";
import { killAgentProcesses } from "../exec.js";
import { branchFor, changedFiles, freshClone, git, install, keepOnlyCommitted, redCommits, removeDir, resetTree, restoreBranch, runTests, startApp } from "../workspace.js";
import { Blocked, hostFor, trackerFor, workDirFor, type Ctx } from "./context.js";
import { bootstrapStage, isBootstrap } from "./bootstrap.js";
import { publishPr } from "./publish.js";
import { notOnboarded, specHash } from "./spec.js";

/**
 * With `spec_review: required`, builds only a ticket whose current text passed the spec review.
 * The queue already filters on labels; this rechecks the freshly fetched ticket, because tracker
 * search can lag a label change, and the text may have changed since the review.
 */
export function specCleared(ctx: Pick<Ctx, "cfg" | "state">, repo: RepoEntry, issue: Issue): boolean {
  if (ctx.cfg.spec_review !== "required") return true;
  if (!issue.labels.includes(LABELS.specOk) || issue.labels.includes(LABELS.specNeedsWork)) return false;
  const seen = ctx.state.get(issue.key)?.specHash;
  if (seen && seen !== specHash(issue)) {
    log.info(`${issue.key}: description changed since the spec review; waiting for a new one`);
    return false;
  }
  return true;
}

export async function buildStage(ctx: Ctx, repo: RepoEntry, queued: Issue): Promise<void> {
  const { cfg, env, state } = ctx;
  const host = hostFor(ctx, repo);
  const tracker = trackerFor(ctx, repo);
  const key = queued.key;
  const branch = branchFor(key);

  if (!specCleared(ctx, repo, queued)) return;

  const step = (s: string) => state.step(key, repo.name, "build", s);
  const dir = workDirFor(ctx, repo, key, "build");
  const evidenceDir = `${dir}-evidence`;
  await removeDir(evidenceDir);
  mkdirSync(evidenceDir, { recursive: true });

  step(`cloning ${repo.base_branch}`);
  const { yml, nav } = await holdOnError(async () => {
    await freshClone(host.remote(repo), dir, repo.base_branch);
    const yml = loadRepoFactoryYml(dir);
    // The navigation notes name the accounts the evidence agent may sign in with,
    // so they are read from the base branch before any repo code or agent runs.
    return { yml, nav: (yml && readWorkspaceText(dir, yml.navigation_doc)) || "" };
  });
  if (!yml) {
    if (isBootstrap(queued)) return bootstrapStage(ctx, repo, queued, dir, evidenceDir);
    throw new Blocked(notOnboarded(repo));
  }
  await git(dir, "checkout", "-b", branch);
  // Recorded now: after the agent has run, its own `origin/*` refs can't be trusted.
  const baseSha = await git(dir, "rev-parse", "HEAD");
  const test = async () => toTestRun(await runTests(yml, dir));

  // The ticket's status and labels don't change until the base commit passes, so a failure leaves it in To Do.
  try {
    await preflight({
      install: () => {
        step("preflight: installing dependencies");
        return install(yml, dir);
      },
      test: () => {
        step(`preflight: testing the untouched ${repo.base_branch}`);
        return test();
      },
      start: async () => {
        step(`preflight: starting the app from ${repo.base_branch}`);
        await (await startApp(yml, dir)).stop();
      },
    });
  } finally {
    // Anything the commands left running (a server, a watcher) would hold the port for the next run.
    await killAgentProcesses("KILL");
  }
  ctx.holds.delete(repo.name);
  await resetTree(dir);

  // The preflight can take a long time: build only what is still queued, as it reads now.
  const stillQueued = (await tracker.find("toBuild", repo)).includes(key);
  const issue = stillQueued ? await tracker.getIssue(key) : undefined;
  if (!issue || ctx.trackers.route(tracker, issue)?.name !== repo.name || !specCleared(ctx, repo, issue)) {
    log.info(`${key}: left the build queue during the preflight, so it isn't built`);
    state.update(key, repo.name, {}, { stage: "build", outcome: "skipped: no longer queued" });
    return;
  }

  await tracker.updateLabels(key, [LABELS.building]);
  await tracker.transitionTo(key, cfg.statuses.in_progress);
  state.update(key, repo.name, { branch }, { stage: "build", outcome: "started" });
  await tracker.comment(
    key,
    `**Factory started building** on branch \`${branch}\`. It will write failing tests first, then the implementation, then open a PR. Labels on this ticket show the current stage.`,
  );

  // 1. Build: red, green, refactor.
  const mode = selectMode(yml, issue);
  const trackerMcp = tracker.agentMcpServers?.() ?? {};
  const trackerMcpTools = Object.keys(trackerMcp).map((name) => `mcp__${name}__*`);
  step(`builder agent working (mode "${mode.name}")`);
  const built = await runClaude(env, {
    agent: "ticket-builder",
    label: `${key}-build`,
    cwd: dir,
    prompt: buildPrompt(issue, yml, mode, repo.base_branch),
    maxTurns: cfg.max_turns.build,
    model: cfg.models.build,
    // The builder's frontmatter has no `tools:` list, so the tracker's MCP tools aren't hidden.
    tools: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "Skill"],
    allowedTools: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "Skill", "mcp__playwright__*", ...trackerMcpTools],
    mcp: { extraServers: trackerMcp, playwrightOutputDir: join(evidenceDir, "builder") },
  });
  state.update(key, repo.name, { costUsd: built.costUsd ?? 0 });
  const status = agentStatus(built.result);
  if (status.status === "BLOCKED") throw new Blocked(`The builder stopped:\n\n${status.reason}`);
  if (!built.ok && status.status !== "DONE") throw new Blocked(`The builder run didn't finish:\n\n${built.result.slice(-2000)}`);

  // 2. The factory's own checks, on the commits that get pushed: protected paths, then red-green.
  step("checking protected paths");
  // Anything the agent left running could change files during the checks, or hold the app's port.
  await killAgentProcesses("KILL");
  await keepOnlyCommitted(dir, branch);
  const changed = await changedFiles(dir, baseSha);
  if (!changed.length) throw new Blocked(`The builder committed no changes on \`${branch}\`.`);
  const bad = protectedViolations(changed, yml.protected_paths);
  if (bad.length) throw new Blocked(`The change touches protected paths: ${bad.map((f) => `\`${f}\``).join(", ")}. A human has to make that change.`);

  const rg = await checkRedGreen({
    redCommits: () => redCommits(dir, baseSha),
    head: () => git(dir, "rev-parse", "HEAD"),
    checkout: async (ref) => {
      step(`red-green check: testing at ${ref.slice(0, 8)}`);
      // Drop what the tests changed or created at the last commit. Ignored files stay.
      await resetTree(dir);
      await git(dir, "checkout", "--quiet", ref);
    },
    install: () => install(yml, dir),
    test,
  });
  if (!rg.ok) throw new Blocked(`Red-green check failed: ${rg.reason}`);
  await restoreBranch(dir, branch, rg.green);
  state.update(key, repo.name, { redSha: rg.red, greenSha: rg.green }, { stage: "build", outcome: "red-green verified" });
  // Tests written in the red commit and then changed later weaken the red proof. Not a block, but a human should look.
  const redFiles = (await git(dir, "show", "--name-only", "--format=", rg.red)).split("\n").filter(Boolean);
  const laterChanged = new Set((await git(dir, "diff", "--name-only", rg.red, rg.green)).split("\n"));
  const testsEdited = redFiles.filter((f) => laterChanged.has(f));
  if (testsEdited.length) log.warn(`${key}: tests from the red commit changed afterwards: ${testsEdited.join(", ")}`);
  const editedNote = testsEdited.length
    ? `**Check this:** tests from the red commit were changed after it: ${testsEdited.map((f) => `\`${f}\``).join(", ")}. Compare with \`git diff ${rg.red.slice(0, 8)} ${rg.green.slice(0, 8)} -- ${testsEdited.join(" ")}\` to make sure no assertion was weakened.`
    : "";

  await publishPr(ctx, repo, issue, {
    yml,
    dir,
    evidenceDir,
    nav,
    verified: rg.green,
    reply: built.result,
    checks: [
      "## Red-green (checked by the factory)",
      `- Red: \`${rg.red.slice(0, 8)}\` - test suite **failed** as expected`,
      `- Green: \`${rg.green.slice(0, 8)}\` - full test suite **passed**`,
      `- Mode: \`${mode.name}\``,
    ],
    proof: `Red-green verified by the factory (red \`${rg.red.slice(0, 8)}\`, green \`${rg.green.slice(0, 8)}\`).`,
    note: editedNote,
  });
}
