// Before the builder runs, the factory proves the untouched base commit installs,
// passes its tests and starts in this environment. A failure here isn't the
// ticket's fault (the code host or a backend is down, or the base branch is
// broken), so no ticket is blocked: the repo's builds are held and retried later.
// A bootstrap build reuses `preflight()` on the new project, where a failure is
// the change's own, and blocks the ticket instead.
import { inconclusive, type TestRun } from "./redgreen.js";

/** The environment or the base branch can't get a build started. */
export class PreflightFailed extends Error {}

/** Runs a step whose failure is never the ticket's fault: any error becomes PreflightFailed. */
export async function holdOnError<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (e) {
    throw new PreflightFailed(e instanceof Error ? e.message : String(e), { cause: e });
  }
}

export interface PreflightDeps {
  install(): Promise<void>;
  test(): Promise<TestRun>;
  /** Starts the app, waits until it is ready, and stops it. */
  start(): Promise<void>;
}

/** Runs install, `check` and `test`, then `start`, on whatever is checked out. Throws PreflightFailed. */
export async function preflight(d: PreflightDeps): Promise<void> {
  await holdOnError(d.install);
  const r = await holdOnError(d.test);
  const noResult = inconclusive(r);
  if (noResult || r.code !== 0) {
    const what = `\`check\`/\`test\` ${noResult ?? `exited with code ${r.code}`}`;
    throw new PreflightFailed(`${what}:\n\n\`\`\`\n${r.output.slice(-3000)}\n\`\`\``);
  }
  await holdOnError(d.start);
}
