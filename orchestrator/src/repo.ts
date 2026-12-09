// The contract between the factory and a target repo: factory.yml, written by
// the onboard-repo skill (or by the bootstrap agent for a new project). The
// factory knows nothing else about a repo.
import { minimatch } from "minimatch";
import { parse } from "yaml";
import { z } from "zod";
import { readWorkspaceText } from "./safe-fs.js";
import type { Issue } from "./trackers/index.js";

const TicketMode = z.object({
  match: z
    .object({
      labels: z.array(z.string()).optional(),
      issue_types: z.array(z.string()).optional(),
    })
    .default({}),
  recipe: z.string().min(1),
});

export const RepoFactoryYmlSchema = z.object({
  install: z.string().min(1),
  check: z.string().optional(),
  test: z.string().min(1),
  start: z.string().min(1),
  port: z.number().int().positive(),
  ready_path: z.string().default("/"),
  navigation_doc: z.string().default("docs/app-navigation.md"),
  protected_paths: z.array(z.string()).default([]),
  commit_style: z
    .object({
      prefixes: z.array(z.string()).default(["feat", "fix", "test", "refactor", "docs"]),
      trailer: z.string().default("Jira: {KEY}"),
    })
    .default({}),
  ticket_modes: z
    .record(TicketMode)
    .refine((m) => "default" in m, { message: "ticket_modes must define a `default` mode" }),
});

export type RepoFactoryYml = z.infer<typeof RepoFactoryYmlSchema>;

export function parseRepoFactoryYml(text: string): RepoFactoryYml {
  return RepoFactoryYmlSchema.parse(parse(text));
}

/** Returns null when the repo hasn't been onboarded. Throws on an invalid file, or one that is a symlink. */
export function loadRepoFactoryYml(repoDir: string): RepoFactoryYml | null {
  const text = readWorkspaceText(repoDir, "factory.yml");
  return text === null ? null : parseRepoFactoryYml(text);
}

/** Picks the ticket mode: the first non-default mode whose labels or issue type match. */
export function selectMode(yml: RepoFactoryYml, issue: Pick<Issue, "labels" | "issueType">): { name: string; recipe: string } {
  for (const [name, mode] of Object.entries(yml.ticket_modes)) {
    if (name === "default") continue;
    const byLabel = mode.match.labels?.some((l) => issue.labels.includes(l)) ?? false;
    const byType = mode.match.issue_types?.some((t) => t.toLowerCase() === issue.issueType.toLowerCase()) ?? false;
    if (byLabel || byType) return { name, recipe: mode.recipe };
  }
  return { name: "default", recipe: yml.ticket_modes.default!.recipe };
}

/** Files that match any protected glob. Always includes the factory's own hard limits. */
export function protectedViolations(changed: string[], globs: string[]): string[] {
  const all = [...globs, ".env", ".env.*", "**/.env", "**/.env.*", "factory.yml"];
  return changed.filter((f) => all.some((g) => minimatch(f, g, { dot: true })));
}

/** Env files a bootstrap commit may not add. `factory.yml` is what it is there to write. */
export function bootstrapViolations(changed: string[]): string[] {
  return protectedViolations(changed, []).filter((f) => f !== "factory.yml");
}

/** Headings that introduce accounts. Matching is deliberately loose: dropping too much costs a note, too little leaks a login. */
const SENSITIVE = /test\s+(users?|accounts?|logins?|credentials?)|credentials?|passwords?/i;

/** The heading a line starts or ends, as its level (1-6, or 7 for a bold line standing in for one) and text. */
function headingAt(lines: string[], i: number): { level: number; text: string } | undefined {
  const line = lines[i]!;
  const atx = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
  if (atx) return { level: atx[1]!.length, text: atx[2]! };
  const bold = /^\s*(\*\*|__)(.+?)\1\s*:?\s*$/.exec(line);
  if (bold) return { level: 7, text: bold[2]! };
  const next = lines[i + 1];
  if (next !== undefined && line.trim() && !/^\s*([-*+>|]|\d+[.)])/.test(line)) {
    const under = /^\s{0,3}(=+|-+)\s*$/.exec(next);
    if (under) return { level: under[1]![0] === "=" ? 1 : 2, text: line };
  }
  return undefined;
}

/**
 * Navigation notes without any section about test accounts: its heading may be
 * ATX, setext or a bold line, sub-sections go with it, and code blocks can't
 * end it. For notes no human has reviewed, so it drops too much rather than too little.
 */
export function withoutTestUsers(nav: string): string {
  const lines = nav.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let skipping = 0; // level of the heading that began the dropped section, 0 when keeping
  let fence: string | undefined;
  lines.forEach((line, i) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = undefined;
    } else if (mark) {
      fence = mark;
    } else {
      const h = headingAt(lines, i);
      // A sub-section of a dropped one stays dropped.
      if (h && !(skipping && h.level > skipping)) skipping = SENSITIVE.test(h.text) ? h.level : 0;
    }
    if (!skipping) out.push(line);
  });
  return out.join("\n");
}
