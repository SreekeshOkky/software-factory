// To Do -> spec reviewer reads the ticket and the repo (read-only) -> the factory
// labels it `factory-spec-ok` or `factory-spec-needs-work` and comments why.
// Runs before build, so a vague or untestable ticket costs a short read-only
// run instead of a full build, review and merge that only fails at verify.
import { createHash } from "node:crypto";
import { lastJsonBlock, runClaude } from "../claude.js";
import { LABELS, type RepoEntry } from "../config.js";
import type { Issue } from "../trackers/index.js";
import { specPrompt } from "../prompts.js";
import { loadRepoFactoryYml, selectMode } from "../repo.js";
import { freshClone } from "../workspace.js";
import { holdOnError } from "../preflight.js";
import { Blocked, hostFor, trackerFor, workDirFor, type Ctx } from "./context.js";

export type SpecVerdict = "READY" | "NEEDS_WORK";

export interface SpecCriterion {
  n: number;
  criterion: string;
  testable: boolean;
  note?: string;
}

export interface SpecReview {
  verdict: SpecVerdict;
  summary: string;
  criteria: SpecCriterion[];
  questions: string[];
  /** Markdown numbered list the human can paste into the description. */
  suggested_criteria?: string;
}

export const notOnboarded = (repo: RepoEntry) =>
  `\`${repo.name}\` has no factory.yml on \`${repo.base_branch}\`, so it isn't onboarded. Run the onboard-repo skill on it first, or, for a new project, add the \`${LABELS.bootstrap}\` label to its setup ticket. If that setup PR is already open, merge it first: this ticket can be retried then.`;

/** What the spec review judges: the text every agent downstream reads. */
export function specHash(issue: Pick<Issue, "summary" | "description">): string {
  return createHash("sha256").update(`${issue.summary.trim()}\n${issue.description.trim()}`).digest("hex").slice(0, 16);
}

export function parseSpecReview(reply: string): SpecReview | null {
  const j = lastJsonBlock<Partial<SpecReview>>(reply);
  if (!j || (j.verdict !== "READY" && j.verdict !== "NEEDS_WORK") || typeof j.summary !== "string") return null;
  const criteria = (Array.isArray(j.criteria) ? j.criteria : []).filter((c) => c && typeof c.criterion === "string" && typeof c.testable === "boolean");
  const questions = (Array.isArray(j.questions) ? j.questions : []).filter((q): q is string => typeof q === "string" && q.trim() !== "");
  // READY with no criteria, or with an untestable one, contradicts itself: treat it as needing work.
  const verdict: SpecVerdict = j.verdict === "READY" && criteria.length && criteria.every((c) => c.testable) ? "READY" : "NEEDS_WORK";
  return {
    verdict,
    summary: j.summary,
    criteria: criteria.map((c, i) => ({ ...c, n: Number.isInteger(c.n) ? c.n : i + 1 })),
    questions,
    suggested_criteria: typeof j.suggested_criteria === "string" && j.suggested_criteria.trim() ? j.suggested_criteria.trim() : undefined,
  };
}

/** The tracker comment for a verdict. `advisory`: the factory builds the ticket even if it needs work. */
export function specComment(r: SpecReview, mode: "advisory" | "required"): string {
  const esc = (s: string) => s.replace(/\|/g, "/").replace(/\n/g, " ");
  const rows = r.criteria.map((c) => `| ${c.n} | ${esc(c.criterion)} | ${c.testable ? "yes" : "**no**"} | ${esc(c.note ?? "")} |`);
  const ready = r.verdict === "READY";
  return [
    ready ? "## Spec review: ready to build" : "## Spec review: needs work before building",
    "",
    r.summary,
    rows.length ? `\n| # | Criterion | Testable | Note |\n| --- | --- | --- | --- |\n${rows.join("\n")}` : "",
    !ready && r.questions.length ? `\n**Questions to settle in the description**\n\n${r.questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}` : "",
    !ready && r.suggested_criteria ? `\n**Suggested acceptance criteria** (copy into the description if you agree)\n\n${r.suggested_criteria}` : "",
    "",
    ready
      ? "_The builder, reviewer and verifier all work from the description as it is now._"
      : [
          "_The factory reads only the summary and description, never comments: answer these by editing the description. It is checked again automatically after the description changes._",
          mode === "advisory"
            ? `_\`spec_review\` is \`advisory\`, so the factory builds this ticket anyway._`
            : `_To build it as it is, remove \`${LABELS.specNeedsWork}\` and add \`${LABELS.specOk}\`._`,
        ].join("\n"),
  ]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");
}

export async function specStage(ctx: Ctx, repo: RepoEntry, issue: Issue): Promise<void> {
  const { env, cfg, state } = ctx;
  if (cfg.spec_review === "off") return;
  const key = issue.key;
  const hash = specHash(issue);
  const seen = state.get(key)?.specHash;
  const hasVerdict = issue.labels.includes(LABELS.specOk) || issue.labels.includes(LABELS.specNeedsWork);
  // Labels were set by an earlier run whose state is gone (new /data volume): trust them.
  if (hasVerdict && !seen) return void state.update(key, repo.name, { specHash: hash });
  // Same text, and a verdict still on the ticket (a dry run sets no labels): nothing to do.
  if (seen === hash && (hasVerdict || env.dryRun)) return;

  const step = (s: string) => state.step(key, repo.name, "spec", s);
  step(`cloning ${repo.base_branch}`);
  const dir = workDirFor(ctx, repo, key, "spec");
  // As in build: a clone that fails (host down, empty repo) isn't this ticket's fault, so builds are held instead.
  const yml = await holdOnError(async () => {
    await freshClone(hostFor(ctx, repo).remote(repo), dir, repo.base_branch);
    return loadRepoFactoryYml(dir);
  });
  if (!yml) {
    if (!issue.labels.includes(LABELS.bootstrap)) throw new Blocked(notOnboarded(repo));
    // There is no repo to judge a setup ticket against: pass it, so the build queue takes it.
    step("new project: no spec review");
    const tracker = trackerFor(ctx, repo);
    await tracker.comment(key, "**Spec review skipped:** this is a new-project setup ticket, and there is no repo yet to judge it against. The agent builds from the description as it is now.");
    await tracker.updateLabels(key, [LABELS.specOk], [LABELS.specNeedsWork]);
    state.update(key, repo.name, { specHash: hash }, { stage: "spec", outcome: "skipped: new project" });
    return;
  }

  step("spec reviewer reading the ticket");
  const res = await runClaude(env, {
    agent: "ticket-spec-reviewer",
    label: `${key}-spec`,
    cwd: dir,
    prompt: specPrompt(issue, yml, selectMode(yml, issue).name),
    maxTurns: cfg.max_turns.spec,
    model: cfg.models.spec,
    allowedTools: ["Read", "Grep", "Glob"],
  });
  state.update(key, repo.name, { costUsd: res.costUsd ?? 0 });
  const review = parseSpecReview(res.result);
  if (!review) throw new Blocked(`The spec reviewer didn't return a verdict:\n\n${res.result.slice(-1500)}`);

  step(`posting verdict ${review.verdict}`);
  const tracker = trackerFor(ctx, repo);
  await tracker.comment(key, specComment(review, cfg.spec_review));
  const [add, remove] = review.verdict === "READY" ? [LABELS.specOk, LABELS.specNeedsWork] : [LABELS.specNeedsWork, LABELS.specOk];
  await tracker.updateLabels(key, [add], [remove]);
  state.update(key, repo.name, { specHash: hash }, { stage: "spec", outcome: review.verdict === "READY" ? "ready" : "needs work" });
}
