// Done -> verifier checks the acceptance criteria on the merged base branch, in
// a browser, without seeing any code. Optional: regression-test PR on full PASS.
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { lastJsonBlock, runClaude } from "../claude.js";
import { LABELS, type RepoEntry } from "../config.js";
import type { Issue } from "../trackers/index.js";
import { log } from "../log.js";
import { regressionPrompt, verifyPrompt } from "../prompts.js";
import { inconclusive, toTestRun } from "../redgreen.js";
import { loadRepoFactoryYml, protectedViolations, type RepoFactoryYml } from "../repo.js";
import { readWorkspaceText, skippedNote, snapshotPngs, UnsafePath } from "../safe-fs.js";
import { changedFiles, freshClone, git, install, keepOnlyCommitted, pushBranch, removeDir, runTests, startApp, type RunningApp } from "../workspace.js";
import { Blocked, hostFor, trackerFor, workDirFor, type Ctx } from "./context.js";

export type Verdict = "PASS" | "FAIL" | "UNTESTABLE";
export interface VerdictRow {
  n: number;
  criterion: string;
  verdict: Verdict;
  evidence: string;
  screenshot?: string;
}

export function parseVerdicts(reply: string): VerdictRow[] | null {
  const j = lastJsonBlock<{ verdicts?: VerdictRow[] }>(reply);
  const rows = j?.verdicts?.filter((v) => v && ["PASS", "FAIL", "UNTESTABLE"].includes(v.verdict));
  return rows?.length ? rows : null;
}

export function verdictTable(rows: VerdictRow[]): string {
  const esc = (s: string) => s.replace(/\|/g, "/").replace(/\n/g, " ");
  return [
    "| # | Criterion | Verdict | Evidence |",
    "| --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.n} | ${esc(r.criterion)} | ${r.verdict === "PASS" ? r.verdict : `**${r.verdict}**`} | ${esc(r.evidence)} |`),
  ].join("\n");
}

export async function verifyStage(ctx: Ctx, repo: RepoEntry, issue: Issue): Promise<void> {
  const { env, cfg, state } = ctx;
  const tracker = trackerFor(ctx, repo);
  const key = issue.key;
  const dir = workDirFor(ctx, repo, key, "verify");
  const shots = `${dir}-shots`;
  await removeDir(shots);
  mkdirSync(shots, { recursive: true });

  const step = (s: string) => state.step(key, repo.name, "verify", s);
  step(`cloning ${repo.base_branch}`);
  await freshClone(hostFor(ctx, repo).remote(repo), dir, repo.base_branch);
  const yml = loadRepoFactoryYml(dir);
  if (!yml) throw new Blocked(`\`${repo.name}\` isn't onboarded (no factory.yml), so it can't be verified.`);
  // Read before any repo code runs, so these are the notes as committed.
  const nav = readWorkspaceText(dir, yml.navigation_doc) ?? "";
  step("installing dependencies");
  await install(yml, dir);

  step("starting the app");
  const app = await startApp(yml, dir);
  step("verifier agent checking criteria in the browser");
  let rows: VerdictRow[] | null = null;
  let reply = "";
  try {
    // cwd is the empty shots dir, not the clone: the verifier must not see code.
    const res = await runClaude(env, {
      agent: "ticket-verifier",
      label: `${key}-verify`,
      cwd: shots,
      prompt: verifyPrompt(issue, app.url, nav),
      maxTurns: cfg.max_turns.verify,
      model: cfg.models.verify,
      allowedTools: ["mcp__playwright__*"],
      mcp: { playwrightOutputDir: shots },
    });
    state.update(key, repo.name, { costUsd: res.costUsd ?? 0 });
    reply = res.result;
    rows = parseVerdicts(reply);

    if (rows && rows.every((r) => r.verdict === "PASS") && cfg.regression_tests) {
      step("writing regression tests");
      await regression(ctx, repo, issue, yml, dir, app).catch((e) => log.warn(`${key}: regression PR failed: ${e}`));
    }
  } finally {
    await app.stop();
  }
  if (!rows) throw new Blocked(`The verifier didn't return verdicts:\n\n${reply.slice(-1500)}`);

  step("posting verdicts to the ticket");
  const failed = rows.filter((r) => r.verdict !== "PASS");
  const snapshot = join(env.dataDir, "tmp", `${repo.name}-${key}-verify-shots`);
  let pngs: string[] = [];
  let screenshotNote = "";
  try {
    const shot = snapshotPngs(shots, snapshot);
    pngs = shot.files;
    screenshotNote = skippedNote(shot.skipped);
  } catch (e) {
    // The verdicts are the result of this stage: post them even without screenshots.
    log.error(e);
    const why = e instanceof UnsafePath ? e.why : ((e as NodeJS.ErrnoException).code ?? "see the factory log");
    screenshotNote = `**No screenshots attached:** the factory couldn't copy them (${why}).`;
  }
  if (screenshotNote) log.warn(`${key}: ${screenshotNote}`);
  await tracker.attach(key, pngs);
  await tracker.comment(
    key,
    [
      `## Verification on \`${repo.base_branch}\`: ${failed.length ? `${failed.length} of ${rows.length} not passing` : `all ${rows.length} criteria pass`}`,
      "",
      verdictTable(rows),
      "",
      "_Checked in a real browser by an agent that saw only this ticket and the running app._",
      screenshotNote ? `\n${screenshotNote}` : "",
      failed.length ? "\nA human decides whether to reopen the ticket or fix the criteria. UNTESTABLE usually means the criterion needs rewording." : "",
    ].join("\n"),
  );
  await tracker.updateLabels(key, [failed.length ? LABELS.verifyFailed : LABELS.verified]);
  state.update(key, repo.name, {}, { stage: "verify", outcome: failed.length ? `${failed.length} not passing` : "all pass" });
  rmSync(snapshot, { recursive: true, force: true });
}

/** Builder agent writes Playwright regression tests for the verified criteria; factory opens a PR. */
async function regression(ctx: Ctx, repo: RepoEntry, issue: Issue, yml: RepoFactoryYml, dir: string, app: RunningApp) {
  const branch = `factory/${issue.key}-regression`;
  await git(dir, "checkout", "-b", branch);
  const baseSha = await git(dir, "rev-parse", "HEAD");
  const res = await runClaude(ctx.env, {
    agent: "ticket-builder",
    label: `${issue.key}-regression`,
    cwd: dir,
    prompt: regressionPrompt(issue, yml, app.url),
    maxTurns: ctx.cfg.max_turns.build,
    model: ctx.cfg.models.build,
    allowedTools: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "mcp__playwright__*"],
    mcp: { playwrightOutputDir: `${dir}-regression-shots` },
  });
  ctx.state.update(issue.key, repo.name, { costUsd: res.costUsd ?? 0 });
  // As in a build, check only what gets pushed. The app runs from this directory, and the verifier is done with it.
  await app.stop();
  await keepOnlyCommitted(dir, branch);
  const verified = await git(dir, "rev-parse", "HEAD");
  const changed = await changedFiles(dir, baseSha);
  if (!changed.length) return;
  const bad = protectedViolations(changed, yml.protected_paths);
  if (bad.length) throw new Error(`the regression tests touch protected paths: ${bad.join(", ")}`);
  await install(yml, dir);
  const suite = toTestRun(await runTests(yml, dir));
  if (suite.code !== 0 || inconclusive(suite)) throw new Error("regression suite does not pass");
  const host = hostFor(ctx, repo);
  if (!ctx.env.dryRun) await pushBranch(dir, host.remote(repo), branch, verified);
  const pr = await host.createPr(repo, {
    head: branch,
    base: repo.base_branch,
    title: `${issue.key}: regression tests`,
    body: `Playwright regression tests for [${issue.key}](${issue.url}), generated after every acceptance criterion passed verification.\n\n${res.result.slice(-3000)}`,
  });
  await trackerFor(ctx, repo).comment(issue.key, `**Regression tests PR:** [${pr.url}](${pr.url})`);
}
