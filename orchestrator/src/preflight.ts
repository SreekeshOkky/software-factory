// Before any agent runs, the factory proves the untouched base commit passes in
// this environment. A failure here isn't the ticket's fault (a backend is down,
// or the base branch is broken), so no ticket is blocked: the repo's builds are
// held and retried later.
import type { TestRun } from "./redgreen.js";

/** The environment or the base branch can't pass its own commands. */
export class PreflightFailed extends Error {}

export interface PreflightDeps {
  install(): Promise<void>;
  test(): Promise<TestRun>;
}

/** Runs install, then `check` and `test`, on whatever is checked out. Throws PreflightFailed. */
export async function preflight(d: PreflightDeps): Promise<void> {
  let r: TestRun;
  try {
    await d.install();
    r = await d.test();
  } catch (e) {
    throw new PreflightFailed(e instanceof Error ? e.message : String(e));
  }
  if (r.code === 0 && !r.timedOut) return;
  const what = r.timedOut ? "`check`/`test` timed out" : `\`check\`/\`test\` exited with code ${r.code}`;
  throw new PreflightFailed(`${what}:\n\n\`\`\`\n${r.output.slice(-3000)}\n\`\`\``);
}
