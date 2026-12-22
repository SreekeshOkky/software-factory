// Poll loop. Each tick, for each repo: close merged PRs, verify Done tickets,
// review open PRs, spec-review To Do tickets, then build at most one new ticket
// (none while the repo's builds are held after a failed preflight). Strictly sequential:
// previews share state (one dev server port, one QA dataset).
import { join } from "node:path";
import { LABELS, loadEnv, loadFactoryConfig, type RepoEntry } from "./config.js";
import { killAgentProcesses } from "./exec.js";
import { log } from "./log.js";
import { PreflightFailed } from "./preflight.js";
import { UnsafePath } from "./safe-fs.js";
import { StateStore } from "./state.js";
import { buildStage } from "./stages/build.js";
import { closeStage } from "./stages/close.js";
import { Blocked, block, buildsHeld, finishBlocks, holdBuilds, trackerFor, type Ctx } from "./stages/context.js";
import { reviewStage } from "./stages/review.js";
import { specStage } from "./stages/spec.js";
import { verifyStage } from "./stages/verify.js";
import { createCodeHosts } from "./hosts/index.js";
import { createTrackers, type Issue } from "./trackers/index.js";
import { existsSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { removeDir } from "./workspace.js";

async function cleanWorkspaces(ctx: Ctx, repo: RepoEntry, key: string, stage: string) {
  const dir = join(ctx.env.workDir, repo.name);
  if (!existsSync(dir)) return;
  for (const d of readdirSync(dir)) if (d.startsWith(`${key}-${stage}`)) await removeDir(join(dir, d)).catch((e) => log.warn(String(e)));
}

type Stage = (ctx: Ctx, repo: RepoEntry, issue: Issue) => Promise<void>;

let stopping = false;

/** Lets the running stage finish and starts no other. */
export function requestStop(): void {
  stopping = true;
}

const QUIET_STAGES = new Set(["close", "spec"]);

async function runStage(ctx: Ctx, name: string, stage: Stage, repo: RepoEntry, key: string, cleanup: string[] = []) {
  // Blocked, but the tracker hasn't heard yet, so its queues still list the ticket.
  const pending = ctx.state.get(key)?.pendingBlock;
  if (pending && !pending.labelled) return;
  const tracker = trackerFor(ctx, repo);
  const issue = await tracker.getIssue(key);
  if (ctx.trackers.route(tracker, issue)?.name !== repo.name) return;
  // Close polls every tick while a PR waits for a human, and spec sees every To Do ticket
  // every tick but usually has nothing to do, so both stay quiet unless they do work.
  const tracked = !QUIET_STAGES.has(name);
  if (tracked) ctx.state.step(key, repo.name, name, "starting");
  try {
    // Anything an earlier stage left running as the agent could race this one's file access.
    if (tracked) await killAgentProcesses("KILL");
    await stage(ctx, repo, issue);
    // Success: drop this stage's clones (node_modules add up fast). Failed stages keep theirs for debugging.
    await cleanWorkspaces(ctx, repo, key, name);
  } catch (e) {
    if (e instanceof PreflightFailed) {
      if (e.cause) log.error(e.cause);
      await holdBuilds(ctx, issue, repo, e.message).catch((err) => log.error("failed to report the preflight", err));
      return;
    }
    const expected = e instanceof Blocked || e instanceof UnsafePath;
    const reason = expected ? e.message : `Unexpected error: \`${e instanceof Error ? e.message : String(e)}\``;
    if (!expected) log.error(e);
    // Block on every other failure so a broken ticket can't burn tokens in a loop.
    await block(ctx, issue, repo, name, reason, cleanup, e instanceof Blocked ? e.addLabels : []);
  } finally {
    // A quiet stage that did work set its own step.
    if (tracked || ctx.state.get(key)?.stage === name) {
      // Also after a blocked or failed stage. Stages run one at a time, so these are all this one's.
      await killAgentProcesses("KILL");
      ctx.state.update(key, repo.name, { stage: undefined, step: undefined });
    }
  }
}

/**
 * Deals with stages that were running when the factory was last killed (a crash, a reboot,
 * a stop that outlasted its grace period). Most just run again, but a started build has left
 * the queue: block it, or, if its PR is already open, let it go on to review. Call it only
 * between ticks, in the one long-running factory: another process's running stage looks the same.
 */
export async function recoverInterrupted(ctx: Ctx): Promise<void> {
  for (const [key, t] of Object.entries(ctx.state.all())) {
    if (!t.stage) continue;
    try {
      const repo = ctx.cfg.repos.find((r) => r.name === t.repo);
      if (repo && t.stage === "build") {
        const tracker = trackerFor(ctx, repo);
        const issue = await tracker.getIssue(key);
        if (issue.labels.includes(LABELS.building)) {
          if (t.prUrl && t.history.at(-1)?.outcome === `PR ${t.prUrl}`) {
            // Labels first: once they are set, a retry finds nothing to do, so the comment can't repeat.
            await tracker.updateLabels(key, [LABELS.prOpen], [LABELS.building]);
            await tracker.comment(key, `**The factory was stopped just after opening the PR:** [${t.prUrl}](${t.prUrl}). It carries on with the review. Screenshots may be missing from this ticket; they are in the PR.`);
          } else {
            await block(ctx, issue, repo, "build", `The factory was stopped during this build (${t.step ?? "step unknown"}), so it didn't finish.`, [LABELS.building]);
          }
        }
      }
      log.warn(`${key}: the ${t.stage} stage was interrupted when the factory last stopped`);
      ctx.state.update(key, t.repo, { stage: undefined, step: undefined });
    } catch (e) {
      // `stage` is still set, so this is tried again before the next tick.
      log.error(`could not recover ${key}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

export async function tick(ctx: Ctx): Promise<void> {
  for (const repo of ctx.cfg.repos) {
    if (stopping) return;
    try {
      const tracker = trackerFor(ctx, repo);
      await finishBlocks(ctx, repo);
      for (const [queue, name, stage] of [["toClose", "close", closeStage], ["toVerify", "verify", verifyStage], ["toReview", "review", reviewStage]] as const) {
        for (const key of await tracker.find(queue, repo)) {
          if (stopping) return;
          await runStage(ctx, name, stage, repo, key);
        }
      }
      if (ctx.cfg.spec_review !== "off") {
        for (const key of await tracker.find("toSpec", repo)) {
          if (stopping) return;
          await runStage(ctx, "spec", specStage, repo, key);
        }
      }
      const [next] = buildsHeld(ctx, repo) ? [] : await tracker.find("toBuild", repo);
      if (next && !stopping) await runStage(ctx, "build", buildStage, repo, next, [LABELS.building]);
    } catch (e) {
      log.error(`tick failed for ${repo.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

async function main() {
  // Files the factory writes into /work stay group-writable for the agent user (shared `work` group).
  process.umask(0o002);
  const cfg = loadFactoryConfig();
  const env = loadEnv();
  // Workspace paths are checked for symlinks (see safe-fs.ts), so start from the real one.
  mkdirSync(env.workDir, { recursive: true });
  env.workDir = realpathSync(env.workDir);
  const tmpDir = join(env.dataDir, "tmp");
  mkdirSync(tmpDir, { recursive: true });
  const ctx: Ctx = {
    cfg,
    env,
    trackers: createTrackers(cfg, env.dryRun),
    hosts: createCodeHosts(cfg, env.dryRun, tmpDir),
    state: new StateStore(join(env.dataDir, "state.json")),
    holds: new Map(),
  };
  log.info(`factory up: ${cfg.repos.map((r) => `${ctx.hosts.for(r).describe(r)}<-${ctx.trackers.for(r).describe(r)}`).join(", ")}${env.dryRun ? " (dry run)" : ""}`);

  const once = process.argv.includes("--once");
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      log.info(`${sig}: finishing the current stage, then exiting`);
      requestStop();
    });
  }
  while (!stopping) {
    // `--once` may run next to the long-running factory, whose stages aren't interrupted.
    if (!once) await recoverInterrupted(ctx);
    await tick(ctx);
    if (once) break;
    for (let i = 0; i < cfg.poll_interval_seconds && !stopping; i++) await new Promise((r) => setTimeout(r, 1000));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    log.error(e);
    process.exit(1);
  });
}
