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
  /** Repos whose builds are paused by a failed preflight, by repo name. In memory: a restart retries at once. */
  holds: Map<string, BuildHold>;
}

export interface BuildHold {
  /** Epoch ms before which no build starts. */
  retryAt: number;
  /** A tracker comment about this outage has been posted. */
  reported: boolean;
}

/** The tracker a repo's tickets live in. */
export const trackerFor = (ctx: Ctx, repo: RepoEntry): Tracker => ctx.trackers.for(repo);

/** The code host a repo lives on. */
export const hostFor = (ctx: Ctx, repo: RepoEntry): CodeHost => ctx.hosts.for(repo);

export const workDirFor = (ctx: Ctx, repo: RepoEntry, key: string, stage: string) => join(ctx.env.workDir, repo.name, `${key}-${stage}`);

/** Thrown for expected stops (not onboarded, red didn't fail, ...): blocks the ticket with a clear reason. */
export class Blocked extends Error {}

/** How to retry a blocked stage. A build only starts from the To Do status, and it has already moved the ticket on. */
export function retryHint(stage: string, todoStatus: string): string {
  const label = `remove the \`${LABELS.blocked}\` label`;
  if (stage === "build") return `Fix the cause, move the ticket back to **${todoStatus}**, and ${label}. The factory will build it again.`;
  return `Fix the cause and ${label}, and the factory will retry this stage.`;
}

/** Marks a ticket blocked with a tracker comment, so a human sees why. */
export async function block(ctx: Ctx, issue: Issue, repo: RepoEntry, stage: string, reason: string, removeLabels: string[] = []) {
  log.warn(`${issue.key} blocked in ${stage}: ${reason}`);
  ctx.state.update(issue.key, repo.name, { lastError: reason }, { stage, outcome: "blocked" });
  const tracker = trackerFor(ctx, repo);
  await tracker.comment(issue.key, `**Factory stopped (${stage})**\n\n${reason}\n\n${retryHint(stage, ctx.cfg.statuses.todo)}`);
  await tracker.updateLabels(issue.key, [LABELS.blocked], removeLabels);
}

export const buildsHeld = (ctx: Ctx, repo: RepoEntry, now = Date.now()): boolean => now < (ctx.holds.get(repo.name)?.retryAt ?? 0);

/**
 * Pauses a repo's builds after a failed preflight. The cause is repo-wide, so the
 * ticket keeps its status and labels, and only the first failure is commented.
 */
export async function holdBuilds(ctx: Ctx, issue: Issue, repo: RepoEntry, reason: string) {
  const seconds = ctx.cfg.preflight_retry_seconds;
  const reported = ctx.holds.get(repo.name)?.reported ?? false;
  const hold: BuildHold = { retryAt: Date.now() + seconds * 1000, reported };
  ctx.holds.set(repo.name, hold);
  log.warn(`${repo.name}: preflight failed, builds held for ${seconds}s (${issue.key} stays queued): ${reason}`);
  ctx.state.update(issue.key, repo.name, { lastError: reason }, reported ? undefined : { stage: "build", outcome: "preflight failed" });
  if (reported) return;
  await trackerFor(ctx, repo).comment(
    issue.key,
    [
      "**Factory can't start this build (preflight)**",
      `\`${repo.base_branch}\` of \`${repo.name}\` fails in the factory before any change is made. This is an environment or base-branch problem, not a problem with this ticket. No agent ran.`,
      reason,
      `Builds for \`${repo.name}\` are paused and retried every ${Math.round(seconds / 60)} min (restart the factory to retry now). Fix the backend or \`${repo.base_branch}\`. Leave this ticket as it is. Further failures aren't commented.`,
    ].join("\n\n"),
  );
  hold.reported = true;
}
