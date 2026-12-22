// A new project: a `factory-bootstrap` ticket on a repo with no factory.yml.
// There is nothing to preflight or red-green against, so the agent creates the
// project and the factory instead proves that what it committed installs, tests
// and starts from a clean tree. A human reviews the PR, factory.yml included.
import { join } from "node:path";
import { runClaude } from "../claude.js";
import { LABELS, type RepoEntry } from "../config.js";
import type { Issue } from "../trackers/index.js";
import { killAgentProcesses } from "../exec.js";
import { log } from "../log.js";
import { preflight, PreflightFailed } from "../preflight.js";
import { bootstrapPrompt } from "../prompts.js";
import { agentStatus, toTestRun } from "../redgreen.js";
import { bootstrapViolations, parseRepoFactoryYml, withoutTestUsers, type RepoFactoryYml } from "../repo.js";
import { readWorkspaceText } from "../safe-fs.js";
import { branchFor, git, install, resetTree, runTests, startApp } from "../workspace.js";
import { Blocked, trackerFor, type Ctx } from "./context.js";
import { publishPr } from "./publish.js";

export const isBootstrap = (issue: Pick<Issue, "labels">): boolean => issue.labels.includes(LABELS.bootstrap);

/**
 * A file of the cleaned tree, so a committed one. Blocks the ticket if it is
 * missing; like every later stage, refuses a symlink or a path out of the repo.
 */
function committed(dir: string, path: string): string {
  const text = readWorkspaceText(dir, path);
  if (text === null) throw new Blocked(`The bootstrap commits have no \`${path}\`, so later tickets couldn't be built.`);
  return text;
}

/** `dir` is a fresh clone of the base branch, and `evidenceDir` an empty directory. */
export async function bootstrapStage(ctx: Ctx, repo: RepoEntry, issue: Issue, dir: string, evidenceDir: string): Promise<void> {
  const { cfg, env, state } = ctx;
  const tracker = trackerFor(ctx, repo);
  const key = issue.key;
  const branch = branchFor(key);
  const step = (s: string) => state.step(key, repo.name, "build", s);

  await git(dir, "checkout", "-b", branch);
  // Recorded now: after the agent has run, its own `origin/*` refs can't be trusted.
  const baseSha = await git(dir, "rev-parse", "HEAD");
  await tracker.updateLabels(key, [LABELS.building]);
  await tracker.transitionTo(key, cfg.statuses.in_progress);
  state.update(key, repo.name, { branch }, { stage: "build", outcome: "bootstrap started" });
  await tracker.comment(
    key,
    `**Factory started setting up the project** on branch \`${branch}\`. It will create the stack, tests, \`CLAUDE.md\`, \`factory.yml\` and docs, then open a PR. Review \`factory.yml\` carefully: its commands run for every later ticket.`,
  );

  step("bootstrap agent creating the project");
  const built = await runClaude(env, {
    agent: "project-bootstrapper",
    label: `${key}-bootstrap`,
    cwd: dir,
    prompt: bootstrapPrompt(issue, repo.base_branch),
    maxTurns: cfg.max_turns.build,
    model: cfg.models.build,
    tools: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "Skill"],
    allowedTools: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "Skill", "mcp__playwright__*"],
    mcp: { playwrightOutputDir: join(evidenceDir, "builder") },
  });
  state.update(key, repo.name, { costUsd: built.costUsd ?? 0 });
  const status = agentStatus(built.result);
  if (status.status === "BLOCKED") throw new Blocked(`The bootstrap agent stopped:\n\n${status.reason}`);
  if (!built.ok && status.status !== "DONE") {
    const why = built.subtype === "error_max_turns" ? `It ran out of turns (\`max_turns.build\` is ${cfg.max_turns.build}).` : `It ended with \`${built.subtype ?? "no result"}\`.`;
    throw new Blocked(`The bootstrap run didn't finish. ${why}\n\n${built.result.slice(-2000)}`);
  }
  // Anything the agent left running would hold the port.
  await killAgentProcesses("KILL");

  step("checking the committed project");
  // Drop everything uncommitted and go back to the branch that gets pushed, in case the agent left it.
  await git(dir, "reset", "--hard", "--quiet");
  await git(dir, "checkout", "--quiet", branch);
  const verified = await git(dir, "rev-parse", "HEAD");
  // Every file any commit touched, so an env file added and deleted again still counts: the push carries the history.
  const touched = [...new Set((await git(dir, "log", "-z", "--format=", "--name-only", "--no-renames", `${baseSha}..HEAD`)).split("\0").filter(Boolean))];
  if (!touched.length) throw new Blocked("The bootstrap agent made no commits.");
  const bad = bootstrapViolations(touched);
  if (bad.length) throw new Blocked(`The commits touch env files: ${bad.map((f) => `\`${f}\``).join(", ")}. A human has to add those.`);

  // A nested repo is a pointer in the commit: its files would pass the checks here and be missing from the push.
  const nested = (await git(dir, "ls-files", "-s")).split("\n").filter((l) => l.startsWith("160000 "));
  if (nested.length) {
    throw new Blocked(`The commits contain nested git repositories or submodules: ${nested.map((l) => `\`${l.split("\t")[1]}\``).join(", ")}. The project must be plain files in this repo.`);
  }
  // Ignored files go too (`-ff`: nested repos as well), so what is proven below is what gets pushed.
  await git(dir, "clean", "-ffdxq");
  const text = committed(dir, "factory.yml");
  let yml: RepoFactoryYml;
  try {
    yml = parseRepoFactoryYml(text);
  } catch (e) {
    throw new Blocked(`The new \`factory.yml\` is invalid:\n\n${e instanceof Error ? e.message : String(e)}`);
  }
  committed(dir, "CLAUDE.md");
  const nav = committed(dir, yml.navigation_doc);

  try {
    await preflight({
      install: () => {
        step("installing the new project");
        return install(yml, dir);
      },
      test: async () => {
        step("testing the new project");
        return toTestRun(await runTests(yml, dir));
      },
      start: async () => {
        step("starting the new project");
        await (await startApp(yml, dir)).stop();
      },
    });
  } catch (e) {
    // Here a failure is the change's fault, not the environment's: block the ticket instead of holding builds.
    if (e instanceof PreflightFailed) {
      if (e.cause) log.error(e.cause);
      const out = e.message.includes("```") ? e.message : `\`\`\`\n${e.message.slice(-3000)}\n\`\`\``;
      throw new Blocked(
        `The new project doesn't install, test and start from a clean tree. That is usually the project, but a down registry or backend looks the same: read the output before changing the description.\n\n${out}`,
      );
    }
    throw e;
  } finally {
    await killAgentProcesses("KILL");
  }
  // The clone, install, test and start all work here, so an earlier outage is over.
  ctx.holds.delete(repo.name);
  await resetTree(dir);
  state.update(key, repo.name, {}, { stage: "build", outcome: "bootstrap checks passed" });

  await publishPr(ctx, repo, issue, {
    yml,
    dir,
    evidenceDir,
    // No human has reviewed these notes yet, so the evidence agent gets no accounts to sign in with.
    nav: withoutTestUsers(nav),
    verified,
    reply: built.result,
    checks: [
      "## Project setup (checked by the factory)",
      "- `factory.yml` is valid, and `CLAUDE.md` and the navigation doc are committed",
      `- \`install\`, ${yml.check ? "`check`, " : ""}\`test\` and \`start\` **passed** from a clean tree`,
      "- No red-green check: there was no project to test against",
    ],
    proof: "The factory checked that the project installs, tests and starts.",
    note: "**Review before merging:** `factory.yml` runs for every later ticket, `CLAUDE.md` is its rulebook, and any test users in the navigation doc must be local seeded accounts.",
  });
}
