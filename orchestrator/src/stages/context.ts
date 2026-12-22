import { join } from "node:path";
import type { Env, FactoryConfig, RepoEntry } from "../config.js";
import { LABELS } from "../config.js";
import type { CodeHost, CodeHosts } from "../hosts/index.js";
import type { Issue, Tracker, Trackers } from "../trackers/index.js";
import { log } from "../log.js";
import type { StateStore } from "../state.js";

export interface Ctx {
  cfg: FactoryConfig;
  env: Env;
  trackers: Trackers;
  hosts: CodeHosts;
  state: StateStore;
  /**
   * Open preflight outages, by repo name. Builds are paused while `now < retryAt`;
   * the entry is removed when a preflight passes. In memory: a restart retries at once.
   */
  holds: Map<string, BuildHold>;
}

export interface BuildHold {
  /** Epoch ms before which no build starts. */
  retryAt: number;
  /** A tracker comment about this outage has been posted. */
  reported: boolean;
  /** Failed preflights in a row, which lengthens the pause. */
  failures: number;
}

/** The tracker a repo's tickets live in. */
export const trackerFor = (ctx: Ctx, repo: RepoEntry): Tracker => ctx.trackers.for(repo);

/** The code host a repo lives on. */
export const hostFor = (ctx: Ctx, repo: RepoEntry): CodeHost => ctx.hosts.for(repo);

export const workDirFor = (ctx: Ctx, repo: RepoEntry, key: string, stage: string) => join(ctx.env.workDir, repo.name, `${key}-${stage}`);

/** Thrown for expected stops (not onboarded, red didn't fail, ...): blocks the ticket with a clear reason. */
export class Blocked extends Error {
  constructor(
    message: string,
    /** Labels to add along with `factory-blocked`. */
    readonly addLabels: string[] = [],
  ) {
    super(message);
  }
}

/** How to retry a blocked stage. A build only starts from the To Do status, and it may have moved the ticket on. */
export function retryHint(stage: string, todoStatus: string): string {
  const label = `remove the \`${LABELS.blocked}\` label`;
  if (stage === "build") return `Fix the cause, move the ticket back to **${todoStatus}** if it has left it, and ${label}. The factory will build it again.`;
  return `Fix the cause and ${label}, and the factory will retry this stage.`;
}

/**
 * Marks a ticket blocked with a tracker comment, so a human sees why. The block is saved
 * first: if the tracker is down, `finishBlocks` completes it later, also after a restart.
 */
export async function block(ctx: Ctx, issue: Pick<Issue, "key">, repo: RepoEntry, stage: string, reason: string, removeLabels: string[] = [], addLabels: string[] = []) {
  log.warn(`${issue.key} blocked in ${stage}: ${reason}`);
  const pendingBlock = {
    stage,
    comment: `**Factory stopped (${stage})**\n\n${reason}\n\n${retryHint(stage, ctx.cfg.statuses.todo)}`,
    addLabels: [...addLabels, LABELS.blocked],
    removeLabels,
  };
  ctx.state.update(issue.key, repo.name, { lastError: reason, pendingBlock }, { stage, outcome: "blocked" });
  await finishBlock(ctx, issue.key, repo);
}

/** Does what is left of a ticket's block. Labels go first: they are what keeps the ticket out of the queues, and can be set twice. */
async function finishBlock(ctx: Ctx, key: string, repo: RepoEntry) {
  const pending = ctx.state.get(key)?.pendingBlock;
  if (!pending) return;
  const tracker = trackerFor(ctx, repo);
  try {
    if (!pending.labelled) {
      await tracker.updateLabels(key, pending.addLabels, pending.removeLabels);
      ctx.state.update(key, repo.name, { pendingBlock: { ...pending, labelled: true } });
    }
    await tracker.comment(key, pending.comment);
    ctx.state.update(key, repo.name, { pendingBlock: undefined });
  } catch (e) {
    log.error(`${key}: the tracker didn't accept the block, trying again at the next poll: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Completes the blocks of `repo` that the tracker didn't accept earlier. */
export async function finishBlocks(ctx: Ctx, repo: RepoEntry) {
  for (const [key, t] of Object.entries(ctx.state.all())) if (t.pendingBlock && t.repo === repo.name) await finishBlock(ctx, key, repo);
}

export const buildsHeld = (ctx: Ctx, repo: RepoEntry, now = Date.now()): boolean => now < (ctx.holds.get(repo.name)?.retryAt ?? 0);

/** The longest the pause grows to, unless the configured pause is longer still. */
const MAX_HOLD_SECONDS = 3600;

const duration = (seconds: number) => (seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

/**
 * Pauses a repo's builds after a failed preflight, twice as long after each
 * failure in a row. The cause is repo-wide, so the ticket keeps its status and
 * labels, and each outage is commented once (retried if posting fails).
 */
export async function holdBuilds(ctx: Ctx, issue: Issue, repo: RepoEntry, reason: string) {
  const base = ctx.cfg.preflight_retry_seconds;
  const max = Math.max(base, MAX_HOLD_SECONDS);
  const prev = ctx.holds.get(repo.name);
  const failures = (prev?.failures ?? 0) + 1;
  const seconds = Math.min(base * 2 ** (failures - 1), max);
  const hold: BuildHold = { retryAt: Date.now() + seconds * 1000, reported: prev?.reported ?? false, failures };
  ctx.holds.set(repo.name, hold);
  log.warn(`${repo.name}: preflight failed, builds held for ${seconds}s (${issue.key} stays queued): ${reason}`);
  // Every ticket that was next in line shows why in `status`, once.
  const outcome = "preflight failed";
  const noted = ctx.state.get(issue.key)?.history.at(-1)?.outcome === outcome;
  ctx.state.update(issue.key, repo.name, { lastError: reason }, noted ? undefined : { stage: "build", outcome });
  if (hold.reported) return;
  await trackerFor(ctx, repo).comment(
    issue.key,
    [
      "**Factory can't start this build (preflight)**",
      `The factory can't get \`${repo.base_branch}\` of \`${repo.name}\` ready before any change is made. This is an environment or base-branch problem, not a problem with this ticket. No agent ran.`,
      reason,
      `Builds for \`${repo.name}\` are paused and retried after ${duration(base)}, then less often (at most every ${duration(max)}). Restart the factory to retry now. Fix the environment or \`${repo.base_branch}\` and leave this ticket as it is. Further failures aren't commented.`,
    ].join("\n\n"),
  );
  hold.reported = true;
}
