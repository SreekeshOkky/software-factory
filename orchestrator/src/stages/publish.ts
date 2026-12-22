// The end of every build: screenshot each criterion, push the branch, open the
// PR and move the ticket on.
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { runClaude } from "../claude.js";
import { LABELS, type RepoEntry } from "../config.js";
import type { Issue } from "../trackers/index.js";
import { log } from "../log.js";
import { evidencePrompt } from "../prompts.js";
import { section } from "../redgreen.js";
import type { RepoFactoryYml } from "../repo.js";
import { skippedNote, snapshotPngs, writeWorkspaceFile } from "../safe-fs.js";
import { branchFor, git, pushBranch, restoreBranch, startApp } from "../workspace.js";
import { Blocked, hostFor, trackerFor, type Ctx } from "./context.js";

export interface Publish {
  yml: RepoFactoryYml;
  dir: string;
  evidenceDir: string;
  /** The commit the factory's checks passed on. Only it and the screenshots are pushed. */
  verified: string;
  /** Navigation notes for the evidence agent. */
  nav: string;
  /** The building agent's final reply, with its Summary and Acceptance criteria. */
  reply: string;
  /** PR body section saying what the factory itself checked. */
  checks: string[];
  /** The same in one sentence, for the ticket. */
  proof: string;
  /** Something a human should look at. Empty if nothing. */
  note: string;
}

export async function publishPr(ctx: Ctx, repo: RepoEntry, issue: Issue, p: Publish): Promise<void> {
  const { cfg, env, state } = ctx;
  const { yml, dir } = p;
  const host = hostFor(ctx, repo);
  const tracker = trackerFor(ctx, repo);
  const key = issue.key;
  const branch = branchFor(key);
  const step = (s: string) => state.step(key, repo.name, "build", s);

  // Evidence: start the app and screenshot each criterion.
  // Playwright MCP writes named screenshots relative to the agent's cwd, so run
  // the agent from inside the shots dir.
  const shotsDir = join(p.evidenceDir, "shots");
  mkdirSync(shotsDir, { recursive: true });
  step("starting the app for screenshots");
  const app = await startApp(yml, dir);
  step("evidence agent taking screenshots");
  let evidenceList = "";
  let captureNote = "";
  try {
    const ev = await runClaude(env, {
      agent: "evidence-capture",
      label: `${key}-evidence`,
      cwd: shotsDir,
      prompt: evidencePrompt(issue, app.url, p.nav),
      maxTurns: cfg.max_turns.evidence,
      model: cfg.models.verify,
      allowedTools: ["mcp__playwright__*"],
      mcp: { playwrightOutputDir: shotsDir },
    });
    state.update(key, repo.name, { costUsd: ev.costUsd ?? 0 });
    if (ev.ok) evidenceList = ev.result;
    else {
      log.warn(`${key}: the screenshot agent didn't finish (${ev.subtype ?? "no result"})`);
      captureNote = "**Screenshot capture failed**, so there may be none or only some. A human should run the app and check each criterion.";
    }
  } finally {
    await app.stop();
  }

  // The agent user owns what is in the shots dir, so only copies made now are used from here on.
  const snapshot = join(env.dataDir, "tmp", `${repo.name}-${key}-build-shots`);
  const { files: pngs, skipped } = snapshotPngs(shotsDir, snapshot);
  const refused = [skippedNote(skipped), captureNote].filter(Boolean).join("\n\n");
  if (skipped.length) log.warn(`${key}: ${skippedNote(skipped)}`);
  const evidenceRel = `.factory/evidence/${key}`;
  // The tests and the app ran in this tree: anything they staged would join the screenshots' commit.
  await restoreBranch(dir, branch, p.verified);
  if (pngs.length) {
    for (const f of pngs) writeWorkspaceFile(dir, join(evidenceRel, basename(f)), readFileSync(f));
    await git(dir, "add", evidenceRel);
    // No hooks: the agent could have planted one that stages other files.
    await git(dir, "-c", "core.hooksPath=/dev/null", "commit", "-m", `docs: add screenshots for ${key}`, "-m", `Factory-Phase: evidence\n${yml.commit_style.trailer.replace("{KEY}", key)}`);
  }

  // Push and open the PR.
  step("pushing and opening the PR");
  if (!env.dryRun) await pushBranch(dir, host.remote(repo), branch, p.verified, evidenceRel);
  const names = pngs.map((f) => basename(f));
  const imgs = names.map((n) => `![${n}](${host.fileUrl(repo, branch, `${evidenceRel}/${n}`)})`).join("\n");
  const body = [
    `Implements [${key}](${issue.url}): ${issue.summary}`,
    "",
    "## Summary",
    section(p.reply, "Summary") || "(builder gave no summary)",
    "",
    "## Acceptance criteria",
    section(p.reply, "Acceptance criteria") || "(builder gave no table)",
    "",
    ...p.checks,
    p.note ? `\n> ${p.note}` : "",
    "",
    "## Screenshots",
    imgs || "_No screenshots captured._",
    refused ? `\n> ${refused}` : "",
    evidenceList ? `\n<details><summary>What each screenshot shows</summary>\n\n${evidenceList}\n</details>` : "",
    "",
    "---",
    "Opened by the software factory. A review agent will comment; a human merges.",
  ].join("\n");
  const pr = await host.createPr(repo, { head: branch, base: repo.base_branch, title: `${key}: ${issue.summary}`, body });
  state.update(key, repo.name, { prNumber: pr.number, prUrl: pr.url }, { stage: "build", outcome: `PR ${pr.url}` });

  // Ticket: screenshots, comment, status, labels.
  step("updating the ticket");
  try {
    await tracker.attach(key, pngs);
    const moved = cfg.statuses.review ? await tracker.transitionTo(key, cfg.statuses.review) : true;
    await tracker.comment(
      key,
      [
        `**PR opened:** [${pr.url}](${pr.url})`,
        "",
        section(p.reply, "Summary"),
        "",
        `${p.proof} ${pngs.length} screenshot(s) attached.`,
        p.note,
        refused,
        moved ? "" : `Couldn't move this ticket to ${cfg.statuses.review}: the workflow has no such transition from its status.`,
      ].join("\n"),
    );
  } catch (e) {
    // The PR exists, so keep it reviewable and say where it is. A rebuild would force-push over it.
    throw new Blocked(
      `The PR was opened, [${pr.url}](${pr.url}), but updating this ticket afterwards failed: ${e instanceof Error ? e.message : String(e)}\n\n**Don't rebuild this ticket.** The PR is reviewed and merged as usual: remove \`${LABELS.blocked}\` to let the factory carry on.`,
      [LABELS.prOpen],
    );
  }
  await tracker.updateLabels(key, [LABELS.prOpen], [LABELS.building]);
  rmSync(snapshot, { recursive: true, force: true });
  log.info(`${key}: PR ${pr.url}`);
}
