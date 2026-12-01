// The factory's own check of the builder's TDD claim. It doesn't trust the
// agent's report: it runs the tests at the red commit (must fail) and at HEAD
// (must pass). A run that was cut short or never started counts as neither.
import type { RunResult } from "./exec.js";

export interface TestRun {
  code: number;
  output: string;
  timedOut: boolean;
  signal?: string | null;
}

export function toTestRun(r: RunResult): TestRun {
  // A tail of each stream, so noisy stderr can't push the test summary out of the report.
  return { code: r.code, output: `${r.stdout.slice(-1999)}\n${r.stderr.slice(-1000)}`, timedOut: r.timedOut, signal: r.signal };
}

/**
 * Shell exit codes that say nothing about the tests: not executable (126), not
 * found (127), and aborted (134), killed (137) or terminated (143) by a signal.
 * Not every code from 128 up: some runners exit with the number of failures.
 */
const NO_RESULT_CODES = new Set([126, 127, 134, 137, 143]);

/** Why a run is neither a pass nor a failure, or undefined if its exit code can be trusted. */
export function inconclusive(r: TestRun): string | undefined {
  if (r.timedOut) return "timed out";
  if (r.signal) return `were killed by ${r.signal}`;
  if (NO_RESULT_CODES.has(r.code)) return `didn't complete (exit code ${r.code})`;
  return undefined;
}

export interface RedGreenDeps {
  redCommits(): Promise<string[]>;
  head(): Promise<string>;
  checkout(ref: string): Promise<void>;
  install(): Promise<void>;
  test(): Promise<TestRun>;
}

export type RedGreenResult = { ok: true; red: string; green: string } | { ok: false; reason: string };

export async function checkRedGreen(d: RedGreenDeps): Promise<RedGreenResult> {
  const reds = await d.redCommits();
  if (reds.length === 0) return { ok: false, reason: "No commit with the `Factory-Phase: red` trailer. Tests must be committed before the implementation." };
  if (reds.length > 1) return { ok: false, reason: `Found ${reds.length} red commits; exactly one is allowed.` };
  const red = reds[0]!;
  const green = await d.head();
  if (green === red) return { ok: false, reason: "The red commit is the last commit: there is no implementation after it." };

  try {
    await d.checkout(red);
    await d.install();
    const atRed = await d.test();
    const noResult = inconclusive(atRed);
    if (noResult) {
      return {
        ok: false,
        reason: `Tests **${noResult}** at the red commit ${red.slice(0, 8)}. That doesn't prove the feature was missing:\n\n\`\`\`\n${atRed.output.slice(-3000)}\n\`\`\``,
      };
    }
    if (atRed.code === 0) {
      return { ok: false, reason: `Tests **passed** at the red commit ${red.slice(0, 8)}, so they don't prove the feature was missing.` };
    }
  } finally {
    await d.checkout(green);
  }

  await d.install();
  const atGreen = await d.test();
  const noResult = inconclusive(atGreen);
  if (atGreen.code !== 0 || noResult) {
    return { ok: false, reason: `Tests ${noResult ?? "fail"} at HEAD ${green.slice(0, 8)}:\n\n\`\`\`\n${atGreen.output.slice(-3000)}\n\`\`\`` };
  }
  return { ok: true, red, green };
}

/** Text between `## <heading>` and the next `## ` / STATUS line in an agent reply. */
export function section(reply: string, heading: string): string {
  const m = reply.match(new RegExp(`##\\s+${heading}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|\\nSTATUS:|$)`, "i"));
  return m?.[1]?.trim() ?? "";
}

export function agentStatus(reply: string): { status: "DONE" | "BLOCKED" | "UNKNOWN"; reason: string } {
  const m = reply.match(/STATUS:\s*(DONE|BLOCKED)\b(.*)$/m);
  if (!m) return { status: "UNKNOWN", reason: "" };
  return { status: m[1] as "DONE" | "BLOCKED", reason: (m[2] ?? "").replace(/^[\s:—-]+/, "").trim() || reply.slice(-1500) };
}
