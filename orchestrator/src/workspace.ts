// Per-ticket working copies and the app process. Every stage gets a fresh
// clone so one stage's leftovers can't leak into the next.
//
// Ownership: the factory (which holds the code host's token) clones from the host
// into `<dir>.src`; the agent user then clones that into `<dir>` and owns it.
// Everything inside `<dir>` (install, tests, app, git) runs as the agent, so
// code or git config the agent writes never runs with the factory's tokens.
// To push, the factory fetches the branch into its own fresh repo and pushes
// from there, never from the agent's repo.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { killAgentProcesses, must, run, sh, spawnArgs, type RunOptions, type RunResult } from "./exec.js";
import { log } from "./log.js";
import type { GitRemote } from "./hosts/index.js";
import type { RepoFactoryYml } from "./repo.js";

export const branchFor = (key: string) => `factory/${key}`;

/** Removes a directory whether the factory or the agent created it. */
export async function removeDir(dir: string): Promise<void> {
  if (!existsSync(dir)) return;
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* agent-owned files the factory can't delete, or read-only directories */
  }
  if (existsSync(dir)) {
    // Not even its owner can empty a read-only directory (a Go module cache has them).
    await run("chmod", ["-R", "u+rwX", dir], { asAgent: true });
    await run("rm", ["-rf", dir], { asAgent: true });
  }
  if (existsSync(dir)) throw new Error(`could not remove ${dir}`);
}

export async function freshClone(remote: GitRemote, dir: string, branch: string): Promise<void> {
  const src = `${dir}.src`;
  await removeDir(dir);
  await removeDir(src);
  mkdirSync(join(dir, ".."), { recursive: true });
  // Factory clone over the network (needs the token); agent clone from it (no token).
  try {
    await must("git", ["clone", "--quiet", "--branch", branch, remote.url, src], { env: remote.env });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Remote branch .* not found/.test(msg)) throw new Error(`\`${branch}\` doesn't exist in the repo yet. Add a first commit on it (for example a README).\n${msg}`, { cause: e });
    throw e;
  }
  await must("git", ["clone", "--quiet", "--no-hardlinks", "--branch", branch, src, dir], { asAgent: true });
  // The agent clone's `origin/<branch>` now names the base commit the stages diff against.
  await removeDir(src);
}

/** git inside an agent workspace, as the agent. */
export const git = (dir: string, ...args: string[]) => must("git", args, { cwd: dir, asAgent: true });

/**
 * Pushes `branch` from an agent workspace without running git in it as the
 * factory: fetch into a fresh factory-owned repo, push from there. Only
 * `factory/*` branches are ever pushed, so a force push is safe.
 *
 * Repo code ran in the workspace after the factory's checks (the tests, the app), and could
 * have moved the branch. So the branch must be at `verified`, the commit that was checked, or
 * at one commit on top of it that changes only files under `evidenceDir`.
 */
export async function pushBranch(agentDir: string, remote: GitRemote, branch: string, verified: string, evidenceDir?: string): Promise<void> {
  if (!branch.startsWith("factory/")) throw new Error(`refusing to push non-factory branch ${branch}`);
  const bundle = `${agentDir}.bundle`;
  await removeDir(bundle);
  // Private to the factory: the agent could swap a repo under /work between the check and the push.
  const tmp = mkdtempSync(join(tmpdir(), "factory-push-"));
  try {
    await pushVerified(tmp, bundle, agentDir, remote, branch, verified, evidenceDir);
  } finally {
    await removeDir(tmp);
    await removeDir(bundle);
  }
}

async function pushVerified(tmp: string, bundle: string, agentDir: string, remote: GitRemote, branch: string, verified: string, evidenceDir?: string) {
  // The agent exports the branch as a bundle: a plain file, so the factory never
  // opens the agent's repository (its hooks and config stay untouched).
  await git(agentDir, "bundle", "create", "--quiet", bundle, `refs/heads/${branch}`);
  await must("git", ["init", "--quiet", tmp]);
  await must("git", ["-C", tmp, "fetch", "--quiet", "--no-tags", bundle, `+refs/heads/${branch}:refs/heads/${branch}`]);
  const tip = await must("git", ["-C", tmp, "rev-parse", `refs/heads/${branch}`]);
  if (tip !== verified) {
    const parents = (await must("git", ["-C", tmp, "rev-list", "--parents", "-n", "1", tip])).split(" ").slice(1);
    const onTop = evidenceDir !== undefined && parents.length === 1 && parents[0] === verified;
    const other = onTop ? (await changedBetween(["-C", tmp], verified, tip)).filter((f) => !f.startsWith(`${evidenceDir}/`)) : [];
    if (!onTop || other.length) {
      const why = other.length ? `it also changes ${other.slice(0, 10).map((f) => `\`${f}\``).join(", ")}` : `it is at ${tip.slice(0, 8)}`;
      throw new Error(`refusing to push \`${branch}\`: it changed after the factory checked ${verified.slice(0, 8)} (${why}). Something the repo's own commands run may have committed or staged files.`);
    }
  }
  await must("git", ["-C", tmp, "push", "--quiet", "--force", remote.url, `${tip}:refs/heads/${branch}`], { env: remote.env });
}

function mustFinish(what: string, r: RunResult): void {
  if (!r.timedOut && r.code === 0) return;
  const how = r.timedOut ? "timed out" : `failed (exit code ${r.code})`;
  throw new Error(`${what} ${how}: ${r.stderr.slice(-2000) || r.stdout.slice(-2000)}`);
}

export async function install(yml: RepoFactoryYml, dir: string): Promise<void> {
  const r = await sh(yml.install, { cwd: dir, timeoutMs: 20 * 60_000, tailChars: 20_000, asAgent: true });
  mustFinish("install", r);
  // The repo's own Playwright needs browsers for its exact version.
  if (existsSync(join(dir, "node_modules/.bin/playwright"))) {
    mustFinish("playwright install", await sh("npx --no-install playwright install chromium", { cwd: dir, timeoutMs: 10 * 60_000, asAgent: true }));
  }
}

export function runTests(yml: RepoFactoryYml, dir: string): Promise<RunResult> {
  const cmd = yml.check ? `${yml.check} && ${yml.test}` : yml.test;
  return sh(cmd, { cwd: dir, timeoutMs: 30 * 60_000, tailChars: 30_000, asAgent: true });
}

/** Drops what running the repo's commands left in the tree. Ignored files (dependencies) stay. */
export async function resetTree(dir: string): Promise<void> {
  await git(dir, "reset", "--hard", "--quiet");
  await git(dir, "clean", "-fd", "--quiet");
}

/**
 * Replaces an agent's workspace with a clone of the `branch` it committed, so that what is
 * checked is what gets pushed: uncommitted and ignored files, work on another branch, and
 * the agent's git config and refs are all gone. Dependencies have to be installed again.
 */
export async function keepOnlyCommitted(dir: string, branch: string): Promise<void> {
  const clean = `${dir}.clean`;
  await removeDir(clean);
  await must("git", ["clone", "--quiet", "--no-hardlinks", "--branch", branch, dir, clean], { asAgent: true });
  await removeDir(dir);
  await must("mv", [clean, dir], { asAgent: true });
}

/** Puts `branch` back at `sha`, a commit the factory checked, dropping whatever repo code did to the branch or tree since. */
export async function restoreBranch(dir: string, branch: string, sha: string): Promise<void> {
  await resetTree(dir);
  await git(dir, "checkout", "--quiet", "-B", branch, sha);
}

/** Commits after `baseSha` that carry the `Factory-Phase: red` trailer, oldest first. */
export async function redCommits(dir: string, baseSha: string): Promise<string[]> {
  const out = await git(dir, "log", "--format=%H", "--reverse", "--grep=^Factory-Phase: red$", `${baseSha}..HEAD`);
  return out.split("\n").filter(Boolean);
}

/**
 * Every path that differs between `baseSha` and HEAD. Pass a commit recorded before the
 * agent ran: it can move `origin/*`. A rename lists both names, and names come unquoted,
 * so neither hides a protected path.
 */
export const changedFiles = (dir: string, baseSha: string): Promise<string[]> => changedBetween([], baseSha, "HEAD", { cwd: dir, asAgent: true });

async function changedBetween(gitArgs: string[], from: string, to: string, o: RunOptions = {}): Promise<string[]> {
  const out = await must("git", [...gitArgs, "diff-tree", "-r", "-z", "--name-only", "--no-renames", "--ignore-submodules=none", from, to], o);
  return out.split("\0").filter(Boolean);
}

export async function waitForHttp(url: string, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

export interface RunningApp {
  url: string;
  stop(): Promise<void>;
}

/** Starts factory.yml `start` as the agent, in its own process group, and waits for ready_path. */
export async function startApp(yml: RepoFactoryYml, dir: string): Promise<RunningApp> {
  const s = spawnArgs("bash", ["-lc", yml.start], { asAgent: true, env: { PORT: String(yml.port), HOST: "127.0.0.1", CI: "true" } });
  const child = spawn(s.file, s.argv, { cwd: dir, detached: true, stdio: ["ignore", "pipe", "pipe"], env: s.env });
  let output = "";
  child.stdout.on("data", (d: Buffer) => (output = (output + d).slice(-5000)));
  child.stderr.on("data", (d: Buffer) => (output = (output + d).slice(-5000)));
  const url = `http://localhost:${yml.port}`;
  const stop = async () => {
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {
      /* already gone, or owned by the agent user */
    }
    // Stages run one at a time and no agent is running while the app stops, so this only hits the app.
    await killAgentProcesses("TERM");
    await new Promise((r) => setTimeout(r, 1500));
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {
      /* gone */
    }
    await killAgentProcesses("KILL");
  };
  const ready = await waitForHttp(url + yml.ready_path, 5 * 60_000);
  if (!ready) {
    await stop();
    throw new Error(`app did not become ready at ${url}${yml.ready_path}:\n${output}`);
  }
  log.info(`app up at ${url}`);
  return { url, stop };
}
