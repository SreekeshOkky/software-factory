import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LABELS, parseFactoryConfig, type FactoryConfig } from "../src/config.js";
import { specPrompt } from "../src/prompts.js";
import { parseRepoFactoryYml } from "../src/repo.js";
import { specCleared } from "../src/stages/build.js";
import type { Ctx } from "../src/stages/context.js";
import { parseSpecReview, specComment, specHash, specStage } from "../src/stages/spec.js";
import { StateStore } from "../src/state.js";
import { jqlFor } from "../src/trackers/jira/index.js";
import type { Issue } from "../src/trackers/index.js";

const config = (spec: string) =>
  parseFactoryConfig(`
statuses: { todo: To Do, in_progress: In Progress, done: Done }
spec_review: ${spec}
repos: [{ name: web, git: "git@github.com:o/w.git", jira: { project: P } }]
`);

const issue = (labels: string[] = [LABELS.specOk], description = "1. toggle in footer\n2. persists after reload"): Issue => ({
  key: "P-1",
  project: "P",
  summary: "Dark mode toggle",
  description,
  descriptionFormat: "Jira wiki markup",
  status: "To Do",
  issueType: "Story",
  labels,
  components: [],
  url: "https://x/browse/P-1",
});

const state = () => new StateStore(join(mkdtempSync(join(tmpdir(), "spec-")), "state.json"));

describe("spec_review config", () => {
  it("is off by default, with a cheap model and a small budget", () => {
    const cfg = parseFactoryConfig(`statuses: { todo: a, in_progress: b, done: c }\nrepos: [{ name: w, git: "git@github.com:o/w.git", jira: { project: P } }]`);
    expect(cfg.spec_review).toBe("off");
    expect(cfg.models.spec).toBe("sonnet");
    expect(cfg.max_turns.spec).toBe(30);
  });
  it("rejects unknown modes", () => {
    expect(() => config("maybe")).toThrow();
  });
});

describe("spec queues", () => {
  it("only gates the build queue when required", () => {
    for (const mode of ["off", "advisory"]) {
      const q = jqlFor(config(mode), config(mode).repos[0]!, LABELS);
      expect(q.toBuild).not.toContain(LABELS.specOk);
      expect(q.toBuild).not.toContain(LABELS.specNeedsWork);
    }
    const cfg = config("required");
    const q = jqlFor(cfg, cfg.repos[0]!, LABELS);
    expect(q.toBuild).toContain(`labels = "${LABELS.specOk}"`);
    expect(q.toBuild).toMatch(/labels not in \([^)]*"factory-spec-needs-work"/);
  });
  it("spec queue looks at To Do tickets that aren't building, open or blocked", () => {
    const cfg = config("required");
    const q = jqlFor(cfg, cfg.repos[0]!, LABELS);
    expect(q.toSpec).toContain('status = "To Do"');
    expect(q.toSpec).toMatch(/labels not in \("factory-building", "factory-pr-open", "factory-blocked"\)/);
  });
});

describe("parseSpecReview", () => {
  it("reads a READY verdict", () => {
    const r = parseSpecReview('```json\n{"verdict":"READY","summary":"ok","criteria":[{"n":1,"criterion":"a","testable":true}],"questions":[]}\n```');
    expect(r?.verdict).toBe("READY");
    expect(r?.criteria).toHaveLength(1);
  });
  it("turns a READY with no criteria or an untestable one into NEEDS_WORK", () => {
    expect(parseSpecReview('```json\n{"verdict":"READY","summary":"ok","criteria":[]}\n```')?.verdict).toBe("NEEDS_WORK");
    expect(parseSpecReview('```json\n{"verdict":"READY","summary":"ok","criteria":[{"criterion":"a","testable":false}]}\n```')?.verdict).toBe("NEEDS_WORK");
  });
  it("drops malformed entries and numbers criteria", () => {
    const r = parseSpecReview('```json\n{"verdict":"NEEDS_WORK","summary":"x","criteria":[{"criterion":"a","testable":false},{"criterion":1}],"questions":["q", "", 3]}\n```');
    expect(r?.criteria).toEqual([{ n: 1, criterion: "a", testable: false }]);
    expect(r?.questions).toEqual(["q"]);
  });
  it("rejects replies without a verdict", () => {
    expect(parseSpecReview("nothing")).toBeNull();
    expect(parseSpecReview('```json\n{"verdict":"MAYBE","summary":"x"}\n```')).toBeNull();
  });
});

describe("specComment", () => {
  const needsWork = parseSpecReview(
    '```json\n{"verdict":"NEEDS_WORK","summary":"No criteria.","criteria":[{"n":1,"criterion":"feels | fast","testable":false,"note":"vague"}],"questions":["Which pages?"],"suggested_criteria":"1. Footer has a toggle"}\n```',
  )!;
  it("tells the human to edit the description and how to override", () => {
    const c = specComment(needsWork, "required");
    expect(c).toContain("needs work");
    expect(c).toContain("| 1 | feels / fast | **no** | vague |");
    expect(c).toContain("1. Which pages?");
    expect(c).toContain("1. Footer has a toggle");
    expect(c).toContain("editing the description");
    expect(c).toContain(`remove \`${LABELS.specNeedsWork}\` and add \`${LABELS.specOk}\``);
  });
  it("says an advisory verdict doesn't hold the build", () => {
    expect(specComment(needsWork, "advisory")).toContain("builds this ticket anyway");
  });
});

describe("specHash", () => {
  it("changes with the summary or description, not surrounding whitespace", () => {
    const a = issue();
    expect(specHash(a)).toBe(specHash({ ...a, description: `\n${a.description}  ` }));
    expect(specHash(a)).not.toBe(specHash({ ...a, description: a.description + "\n3. works offline" }));
    expect(specHash(a)).not.toBe(specHash({ ...a, summary: "Other" }));
  });
});

describe("specStage skips work it already did", () => {
  // A ctx whose host throws: reaching the clone means the stage decided to run.
  const ctx = (cfg: FactoryConfig, st: StateStore, dryRun = false) =>
    ({
      cfg,
      env: { dataDir: "/nope", workDir: "/nope", dryRun },
      state: st,
      hosts: { for: () => ({ remote: () => { throw new Error("would clone"); } }) },
      trackers: {},
    }) as unknown as Ctx;
  const repo = config("required").repos[0]!;

  it("does nothing when off", async () => {
    await expect(specStage(ctx(config("off"), state()), repo, issue([]))).resolves.toBeUndefined();
  });
  it("adopts labels left by an earlier run when its state is gone", async () => {
    const st = state();
    await specStage(ctx(config("required"), st), repo, issue());
    expect(st.get("P-1")?.specHash).toBe(specHash(issue()));
  });
  it("skips unchanged text that already has a verdict", async () => {
    const st = state();
    st.update("P-1", "web", { specHash: specHash(issue()) });
    await expect(specStage(ctx(config("required"), st), repo, issue())).resolves.toBeUndefined();
  });
  it("reviews again when the description changes", async () => {
    const st = state();
    st.update("P-1", "web", { specHash: specHash(issue()) });
    await expect(specStage(ctx(config("required"), st), repo, issue(undefined, "1. something else"))).rejects.toThrow("would clone");
  });
  it("reviews a new ticket, and again if a human removes the verdict", async () => {
    await expect(specStage(ctx(config("advisory"), state()), repo, issue([]))).rejects.toThrow("would clone");
    const st = state();
    st.update("P-1", "web", { specHash: specHash(issue()) });
    await expect(specStage(ctx(config("required"), st), repo, { ...issue(), labels: [] })).rejects.toThrow("would clone");
  });
  it("doesn't repeat itself in a dry run, which sets no labels", async () => {
    const st = state();
    st.update("P-1", "web", { specHash: specHash(issue()) });
    await expect(specStage(ctx(config("required"), st, true), repo, { ...issue(), labels: [] })).resolves.toBeUndefined();
  });
});

describe("specCleared (build gate)", () => {
  const repo = config("required").repos[0]!;
  it("always clears when not required", () => {
    expect(specCleared({ cfg: config("advisory"), state: state() }, repo, { ...issue(), labels: [] })).toBe(true);
  });
  it("needs spec-ok without needs-work", () => {
    const cfg = config("required");
    expect(specCleared({ cfg, state: state() }, repo, issue())).toBe(true);
    expect(specCleared({ cfg, state: state() }, repo, { ...issue(), labels: [] })).toBe(false);
    expect(specCleared({ cfg, state: state() }, repo, issue([LABELS.specOk, LABELS.specNeedsWork]))).toBe(false);
  });
  it("holds a ticket whose text changed since its review", () => {
    const st = state();
    st.update("P-1", "web", { specHash: specHash(issue()) });
    expect(specCleared({ cfg: config("required"), state: st }, repo, issue(undefined, "1. changed"))).toBe(false);
  });
});

describe("spec prompt", () => {
  it("carries the ticket, navigation doc and protected paths, with read-only framing", () => {
    const yml = parseRepoFactoryYml("install: i\ntest: t\nstart: s\nport: 1\nprotected_paths: [db/migrations/**]\nticket_modes:\n  default: { recipe: r }");
    const p = specPrompt(issue(), yml, "default");
    expect(p).toContain("persists after reload");
    expect(p).toContain("docs/app-navigation.md");
    expect(p).toContain("db/migrations/**");
    expect(p).toContain("CLAUDE.md");
  });
});
