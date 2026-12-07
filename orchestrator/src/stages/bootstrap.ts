// A new project: a `factory-bootstrap` ticket on a repo with no factory.yml.
// There is nothing to preflight or red-green against, so the agent creates the
// project and the factory instead proves that what it committed installs, tests
// and starts from a clean tree. A human reviews the PR, factory.yml included.
//
// Nothing here has been reviewed yet, so the factory never opens the agent's
// files itself (a symlink or `../` path could point at its own secrets): it
// reads committed blobs through git, as the agent.
import { join } from "node:path";
import { runClaude } from "../claude.js";
import { LABELS, type RepoEntry } from "../config.js";
import type { Issue } from "../trackers/index.js";
import { killAgentProcesses } from "../exec.js";
import { preflight, PreflightFailed } from "../preflight.js";
import { bootstrapPrompt } from "../prompts.js";
import { agentStatus, toTestRun } from "../redgreen.js";
import { bootstrapViolations, parseRepoFactoryYml, withoutTestUsers, type RepoFactoryYml } from "../repo.js";
import { branchFor, changedFiles, git, install, resetTree, runTests, startApp } from "../workspace.js";
import { Blocked, trackerFor, type Ctx } from "./context.js";
import { publishPr } from "./publish.js";

export const isBootstrap = (issue: Pick<Issue, "labels">): boolean => issue.labels.includes(LABELS.bootstrap);

/** A committed file's content. Blocks the ticket if the commit doesn't have it. */
async function committed(dir: string, path: string): Promise<string> {
  try {
    return await git(dir, "show", `HEAD:${path}`);
  } catch {
    throw new Blocked(`The bootstrap commits have no \`${path}\`, so later tickets couldn't be built.`);
  }
}

/** `dir` is a fresh clone of the base branch, and `evidenceDir` an empty directory. */
export async function bootstrapStage(ctx: Ctx, repo: RepoEntry, issue: Issue, dir: string, evidenceDir: string): Promise<void> {
  const { cfg, env, state } = ctx;
  const tracker = trackerFor(ctx, repo);
  const key = issue.key;
  const branch = branchFor(key);
  const step = (s: string) => state.step(key, repo.name, "build", s);

  await git(dir, "checkout", "-b", branch);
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
  if (!built.ok && status.status !== "DONE") throw new Blocked(`The bootstrap run didn't finish:\n\n${built.result.slice(-2000)}`);
  // Anything the agent left running would hold the port.
  await killAgentProcesses("KILL");

  step("checking the committed project");
  // Drop everything uncommitted and go back to the branch that gets pushed, in case the agent left it.
  await git(dir, "reset", "--hard", "--quiet");
  await git(dir, "checkout", "--quiet", branch);
  const changed = await changedFiles(dir, repo.base_branch);
  if (!changed.length) throw new Blocked("The bootstrap agent made no commits.");
  const bad = bootstrapViolations(changed);
  if (bad.length) throw new Blocked(`The change adds env files: ${bad.map((f) => `\`${f}\``).join(", ")}. A human has to add those.`);

  // Ignored files go too, so what is proven below is what gets pushed.
  await git(dir, "clean", "-fdxq");
  const text = await committed(dir, "factory.yml");
  let yml: RepoFactoryYml;
  try {
    yml = parseRepoFactoryYml(text);
  } catch (e) {
    throw new Blocked(`The new \`factory.yml\` is invalid:\n\n${e instanceof Error ? e.message : String(e)}`);
  }
  await committed(dir, "CLAUDE.md");
  const nav = await committed(dir, yml.navigation_doc);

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
    if (e instanceof PreflightFailed) throw new Blocked(`The new project doesn't install, test and start from a clean clone:\n\n${e.message}`);
    throw e;
  } finally {
    await killAgentProcesses("KILL");
  }
  await resetTree(dir);
  state.update(key, repo.name, {}, { stage: "build", outcome: "bootstrap checks passed" });

  await publishPr(ctx, repo, issue, {
    yml,
    dir,
    evidenceDir,
    // No human has reviewed these notes yet, so the evidence agent gets no accounts to sign in with.
    nav: withoutTestUsers(nav),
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
