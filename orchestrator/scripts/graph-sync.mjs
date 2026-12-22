// Keeps knowledge-graph/ (an Obsidian vault) in step with the code.
//
//   npm run graph:sync                  rewrite depends_on / tested_by / tests from the imports
//   npm run graph:check                 change nothing; exit 1 if anything is wrong
//   ... -- --base <ref>                 compare with <ref> (default origin/main) for the stale-note warnings
//
// Errors: broken links, missing `source` paths, code or test files without a note,
// and (check only) out-of-date dependencies. A changed source file whose note text
// didn't change is only a warning: many code changes don't affect the description.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const VAULT = "knowledge-graph";
const SRC = "orchestrator/src";
const TEST = "orchestrator/test";
/** Frontmatter this script owns. Everything else in a note is written by hand. */
const GENERATED = ["depends_on", "tested_by", "tests"];

const args = process.argv.slice(2);
const check = args.includes("--check");
const baseArg = args.includes("--base") ? args[args.indexOf("--base") + 1] : undefined;
if (args.includes("--base") && !baseArg) throw new Error("--base needs a git ref");
const base = baseArg ?? "origin/main";
const errors = [];
const warnings = [];

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const walk = (dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => posix.join(dir, posix.relative(join(ROOT, dir), join(e.parentPath, e.name))))
    .sort();
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function split(text, path) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) throw new Error(`${path}: no frontmatter`);
  const doc = parseDocument(m[1]);
  if (doc.errors.length) throw new Error(`${path}: ${doc.errors[0].message}`);
  return { doc, fm: doc.toJS() ?? {}, body: text.slice(m[0].length) };
}

// --- Load the vault ---
const vaultFiles = walk(VAULT).filter((f) => !f.includes("/."));
const notes = [];
for (const path of vaultFiles.filter((f) => f.endsWith(".md"))) {
  try {
    const n = split(read(path), path);
    // A note made in Obsidian without a `kind` isn't part of the code map; its links are still checked.
    notes.push({ path, title: basename(path, ".md"), ...n, source: [n.fm.source ?? []].flat() });
  } catch (e) {
    errors.push(e.message);
  }
}

// --- Which note describes which file: a module, stage or test note's first `source` ---
const owner = new Map();
for (const n of notes) {
  for (const s of n.source) if (!existsSync(join(ROOT, s))) errors.push(`${n.path}: source "${s}" doesn't exist`);
  const first = n.source[0];
  if (!first || !["module", "stage", "test"].includes(n.fm.kind)) continue;
  if (owner.has(first)) errors.push(`${n.path}: ${first} already has a note (${owner.get(first).path})`);
  else owner.set(first, n);
}
const code = walk(SRC).filter((f) => f.endsWith(".ts"));
const tests = walk(TEST).filter((f) => f.endsWith(".test.ts"));
for (const f of [...code, ...tests]) {
  if (!owner.has(f)) errors.push(`${f} has no note: add one whose first \`source\` is this file (kind: ${f.startsWith(TEST) ? "test" : "module"})`);
}

// --- Dependencies from the imports ---
function imports(file) {
  const out = new Set();
  for (const m of read(file).matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.[^"']+)["']/g)) {
    const dep = owner.get(posix.join(posix.dirname(file), m[1]).replace(/\.js$/, ".ts"));
    if (dep) out.add(`[[${dep.title}]]`);
  }
  return [...out];
}
const wanted = new Map(notes.map((n) => [n, {}]));
for (const f of [...code, ...tests]) {
  const n = owner.get(f);
  if (!n) continue;
  const deps = imports(f);
  if (!f.startsWith(TEST)) wanted.get(n).depends_on = deps;
  else {
    wanted.get(n).tests = deps;
    for (const d of deps) {
      const target = notes.find((x) => `[[${x.title}]]` === d);
      (wanted.get(target).tested_by ??= []).push(`[[${n.title}]]`);
    }
  }
}
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
let updated = 0;
for (const [n, want] of wanted) {
  const stale = GENERATED.filter((k) => !same([n.fm[k] ?? []].flat(), want[k] ?? []));
  if (!stale.length) continue;
  if (check) {
    errors.push(`${n.path}: ${stale.join(", ")} out of date; run \`npm run graph:sync\` in orchestrator/`);
    continue;
  }
  for (const k of stale) want[k]?.length ? n.doc.set(k, want[k]) : n.doc.delete(k);
  writeFileSync(join(ROOT, n.path), `---\n${n.doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${n.body}`);
  updated++;
}

// --- Links ---
// Obsidian resolves a link by file name (case-insensitive), or by path from the vault root.
const targets = new Set();
for (const f of vaultFiles) {
  const p = f.slice(VAULT.length + 1).replace(/\.md$/, "").toLowerCase();
  targets.add(p).add(posix.basename(p));
}
for (const n of notes) {
  const kept = Object.entries(n.fm).filter(([k]) => !GENERATED.includes(k));
  const text = `${JSON.stringify(kept)}\n${n.body.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "")}`;
  for (const m of text.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const target = m[1].split(/\\*[|#]/)[0].trim().replace(/\.md$/, "").toLowerCase();
    if (target && !targets.has(target)) errors.push(`${n.path}: broken link [[${m[1]}]]`);
  }
}
for (const f of vaultFiles.filter((x) => x.endsWith(".canvas"))) {
  try {
    for (const node of JSON.parse(read(f)).nodes ?? []) {
      if (node.type === "file" && !existsSync(join(ROOT, VAULT, node.file))) errors.push(`${f}: card points to missing "${node.file}"`);
    }
  } catch (e) {
    errors.push(`${f}: ${e.message}`);
  }
}

// --- Notes that may be stale: a source changed since `base`, but the hand-written text didn't ---
const prose = ({ fm, body }) => JSON.stringify([Object.entries(fm).filter(([k]) => !GENERATED.includes(k)), body.trim()]);
let mergeBase;
try {
  mergeBase = git("merge-base", base, "HEAD").trim();
} catch {
  // An explicit base that can't be resolved means CI is misconfigured, so don't pass quietly.
  (baseArg ? errors : warnings).push(`can't compare with ${base}, so stale notes weren't checked`);
}
if (mergeBase) {
  // Working tree against the merge base, so uncommitted work counts too.
  const changed = new Set(git("-c", "core.quotePath=false", "diff", "--name-only", mergeBase).split("\n").filter(Boolean));
  const unchangedNote = (n) => {
    try {
      return prose(split(git("show", `${mergeBase}:${n.path}`), n.path)) === prose(n);
    } catch {
      return false; // new since the base
    }
  };
  for (const file of changed) {
    const stale = notes.filter((n) => n.source.includes(file) && unchangedNote(n)).map((n) => n.title);
    if (stale.length) warnings.push(`${file} changed; check these notes still describe it: ${stale.join(", ")}`);
  }
}

// --- Report ---
const ci = process.env.GITHUB_ACTIONS === "true";
const esc = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
for (const w of warnings) console.log(ci ? `::warning title=Knowledge graph::${esc(w)}` : `warning: ${w}`);
for (const e of errors) console.log(ci ? `::error title=Knowledge graph::${esc(e)}` : `error: ${e}`);
if (process.env.GITHUB_STEP_SUMMARY && errors.length + warnings.length) {
  const list = (h, xs) => (xs.length ? `### ${h}\n${xs.map((x) => `- ${x}`).join("\n")}\n\n` : "");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, list("Knowledge graph errors", errors) + list("Notes to check", warnings));
}
console.log(`knowledge graph: ${notes.length} notes, ${updated} updated, ${errors.length} error(s), ${warnings.length} warning(s)`);
if (errors.length) process.exitCode = 1;
