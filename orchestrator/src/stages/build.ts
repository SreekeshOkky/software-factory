// To Do -> preflight -> In Progress -> (red, green, evidence) -> PR -> In Review.
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { runClaude } from "../claude.js";
import { LABELS, type RepoEntry } from "../config.js";
import type { Issue } from "../trackers/index.js";
import { log } from "../log.js";
import { holdOnError, preflight } from "../preflight.js";
import { buildPrompt, evidencePrompt } from "../prompts.js";
import { agentStatus, checkRedGreen, section, toTestRun } from "../redgreen.js";
import { loadRepoFactoryYml, protectedViolations, selectMode } from "../repo.js";
import { readWorkspaceText, snapshotPngs, writeWorkspaceFile } from "../safe-fs.js";
import { killAgentProcesses } from "../exec.js";
import { branchFor, changedFiles, freshClone, git, install, pushBranch, redCommits, removeDir, resetTree, runTests, startApp } from "../workspace.js";
import { Blocked, hostFor, trackerFor, workDirFor, type Ctx } from "./context.js";
import { specHash } from "./spec.js";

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
  if (!yml) throw new Blocked(`\`${repo.name}\` has no factory.yml on \`${repo.base_branch}\`, so it isn't onboarded. Run the onboard-repo skill on it first.`);
  await git(dir, "checkout", "-b", branch);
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

  // 2. The factory's own checks: protected paths, then red-green.
  step("checking protected paths");
  const changed = await changedFiles(dir, repo.base_branch);
  if (!changed.length) throw new Blocked("The builder made no commits.");
  const bad = protectedViolations(changed, yml.protected_paths);
  if (bad.length) throw new Blocked(`The change touches protected paths: ${bad.map((f) => `\`${f}\``).join(", ")}. A human has to make that change.`);

  const rg = await checkRedGreen({
    redCommits: () => redCommits(dir, repo.base_branch),
    head: () => git(dir, "rev-parse", "HEAD"),
    checkout: async (ref) => {
      step(`red-green check: testing at ${ref.slice(0, 8)}`);
      await git(dir, "checkout", "--quiet", ref);
    },
    install: () => install(yml, dir),
    test,
  });
  if (!rg.ok) throw new Blocked(`Red-green check failed: ${rg.reason}`);
  await git(dir, "checkout", "--quiet", branch);
  state.update(key, repo.name, { redSha: rg.red, greenSha: rg.green }, { stage: "build", outcome: "red-green verified" });
  // Tests written in the red commit and then changed later weaken the red proof. Not a block, but a human should look.
  const redFiles = (await git(dir, "show", "--name-only", "--format=", rg.red)).split("\n").filter(Boolean);
  const laterChanged = new Set((await git(dir, "diff", "--name-only", rg.red, rg.green)).split("\n"));
  const testsEdited = redFiles.filter((f) => laterChanged.has(f));
  if (testsEdited.length) log.warn(`${key}: tests from the red commit changed afterwards: ${testsEdited.join(", ")}`);
  const editedNote = testsEdited.length
    ? `**Check this:** tests from the red commit were changed after it: ${testsEdited.map((f) => `\`${f}\``).join(", ")}. Compare with \`git diff ${rg.red.slice(0, 8)} ${rg.green.slice(0, 8)} -- ${testsEdited.join(" ")}\` to make sure no assertion was weakened.`
    : "";

  // 3. Evidence: start the app and screenshot each criterion.
  // Playwright MCP writes named screenshots relative to the agent's cwd, so run
  // the agent from inside the shots dir.
  const shotsDir = join(evidenceDir, "shots");
  mkdirSync(shotsDir, { recursive: true });
  step("starting the app for screenshots");
  const app = await startApp(yml, dir);
  step("evidence agent taking screenshots");
  let evidenceList = "";
  try {
    const ev = await runClaude(env, {
      agent: "evidence-capture",
      label: `${key}-evidence`,
      cwd: shotsDir,
      prompt: evidencePrompt(issue, app.url, nav),
      maxTurns: cfg.max_turns.evidence,
      model: cfg.models.verify,
      allowedTools: ["mcp__playwright__*"],
      mcp: { playwrightOutputDir: shotsDir },
    });
    state.update(key, repo.name, { costUsd: ev.costUsd ?? 0 });
    evidenceList = ev.result;
  } finally {
    await app.stop();
  }

  // The agent user owns what is in the shots dir, so only copies made now are used from here on.
  const snapshot = join(env.dataDir, "tmp", `${repo.name}-${key}-build-shots`);
  const { files: pngs, skipped } = snapshotPngs(shotsDir, snapshot);
  if (skipped.length) log.warn(`${key}: ignored screenshots that aren't plain files: ${skipped.join(", ")}`);
  const evidenceRel = `.factory/evidence/${key}`;
  if (pngs.length) {
    for (const f of pngs) writeWorkspaceFile(dir, join(evidenceRel, basename(f)), readFileSync(join(snapshot, f)));
    await git(dir, "add", evidenceRel);
    await git(dir, "commit", "-m", `docs: add screenshots for ${key}`, "-m", `Factory-Phase: evidence\n${yml.commit_style.trailer.replace("{KEY}", key)}`);
  }

  // 4. Push and open the PR.
  step("pushing and opening the PR");
  if (!env.dryRun) await pushBranch(dir, host.remote(repo), branch);
  const names = pngs.map((f) => basename(f));
  const imgs = names.map((n) => `![${n}](${host.fileUrl(repo, branch, `${evidenceRel}/${n}`)})`).join("\n");
  const body = [
    `Implements [${key}](${issue.url}): ${issue.summary}`,
    "",
    "## Summary",
    section(built.result, "Summary") || "(builder gave no summary)",
    "",
    "## Acceptance criteria",
    section(built.result, "Acceptance criteria") || "(builder gave no table)",
    "",
    "## Red-green (checked by the factory)",
    `- Red: \`${rg.red.slice(0, 8)}\` - test suite **failed** as expected`,
    `- Green: \`${rg.green.slice(0, 8)}\` - full test suite **passed**`,
    `- Mode: \`${mode.name}\``,
    editedNote ? `\n> ${editedNote}` : "",
    "",
    "## Screenshots",
    imgs || "_No screenshots captured._",
    evidenceList ? `\n<details><summary>What each screenshot shows</summary>\n\n${evidenceList}\n</details>` : "",
    "",
    "---",
    "Opened by the software factory. A review agent will comment; a human merges.",
  ].join("\n");
  const pr = await host.createPr(repo, { head: branch, base: repo.base_branch, title: `${key}: ${issue.summary}`, body });
  state.update(key, repo.name, { prNumber: pr.number, prUrl: pr.url }, { stage: "build", outcome: `PR ${pr.url}` });

  // 5. Ticket: screenshots, comment, status, labels.
  step("updating the ticket");
  await tracker.attach(key, pngs.map((f) => join(snapshot, f)));
  await tracker.comment(
    key,
    [
      `**PR opened:** [${pr.url}](${pr.url})`,
      "",
      section(built.result, "Summary"),
      "",
      `Red-green verified by the factory (red \`${rg.red.slice(0, 8)}\`, green \`${rg.green.slice(0, 8)}\`). ${pngs.length} screenshot(s) attached.`,
      editedNote,
    ].join("\n"),
  );
  if (cfg.statuses.review) await tracker.transitionTo(key, cfg.statuses.review);
  await tracker.updateLabels(key, [LABELS.prOpen], [LABELS.building]);
  rmSync(snapshot, { recursive: true, force: true });
  log.info(`${key}: PR ${pr.url}`);
}
