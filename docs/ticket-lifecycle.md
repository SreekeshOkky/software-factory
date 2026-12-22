# How a Jira ticket moves through the factory

This page follows one ticket from **To Do** to a verified feature. It covers every way the ticket can stop, and what you do to get it moving again. The [README](../README.md#how-a-ticket-flows) has the short version.

```
             ┌──────────── factory-blocked (any stage) ◀────────────┐
             │                                                       │
 To Do ──▶ SPEC ──▶ BUILD ──▶ PR open ──▶ REVIEW ──▶ human merges ──▶ CLOSE ──▶ Done ──▶ VERIFY
 (you)    (optional)  In Progress          comments    (you)          ticket → Done        │
            └─▶ factory-spec-needs-work (you edit the description)                         │
                                                                                 ├─▶ factory-verified (+ optional regression-test PR)
                                                                                 └─▶ factory-verify-failed  (you decide)
```

## 1. What the factory reads from a ticket

The factory picks up a ticket only if all of these are true:

- It is in a project listed under `repos` in `factory.config.yml`. If that repo entry sets a `component`, the ticket must have that component too.
- It has the **`factory-enabled`** label.
- It is in the status the stage looks for (see [the stages](#2-the-stages)).

From the ticket, the agents get **only the summary and the description**. Nothing else is fetched: not the comments, attachments, linked issues or history ([trackers/jira](../orchestrator/src/trackers/jira/index.ts), [prompts.ts](../orchestrator/src/prompts.ts)). The builder, reviewer, evidence agent and verifier all see the same text.

This has consequences:

- **The description is the specification.** If the developer and the stakeholder agreed changes in comments before the ticket went to To Do, write the outcome into the description. The builder builds from the description, the reviewer reviews against it, and the verifier passes or fails the app against it. If a change was only agreed in a comment, the verifier may FAIL behaviour that is actually right.
- **Answers in comments are ignored.** If the factory blocks a ticket and you reply in a comment, the next run won't see your reply. Edit the description.
- **Every run starts fresh.** A retry doesn't carry over the previous attempt's reason, review or verdicts.
- With `JIRA_ROVO_MCP=true` the builder *can* look up comments and linked issues itself, but nothing tells it to. Don't rely on it. The reviewer and verifier never have it.

Write acceptance criteria as numbered, checkable outcomes. With `spec_review` on, the [spec stage](#spec-to-do--ready-to-build) checks this before anything is built. The builder writes at least one test per criterion. The verifier gives each criterion PASS, FAIL or UNTESTABLE. If a ticket has no criteria, the builder derives them from the description and says so. The verifier, though, may then extract different ones, so explicit criteria are much safer.

## 2. The stages

Every poll (60 s by default), for each repo, the factory runs: **close → verify → review → spec → build (at most one ticket)**. Stages run one at a time.

### Spec: To Do → ready to build

Runs only when `spec_review` in `factory.config.yml` is `advisory` or `required`. Looks at every To Do ticket that doesn't have `factory-building`, `factory-pr-open` or `factory-blocked`, and skips any it has already judged unless the summary or description has changed since.

1. Clones the base branch. If the repo has no `factory.yml`, the ticket is blocked as not onboarded. A `factory-bootstrap` ticket is instead passed with `factory-spec-ok` and a comment saying the review was skipped.
2. The **ticket-spec-reviewer** (read-only, Sonnet by default) reads the ticket, `CLAUDE.md`, the navigation notes and as much code as it needs. It checks that:
   - there are numbered acceptance criteria;
   - each one names an observable outcome the verifier can check in a browser, without logging in;
   - the ticket fits the repo: no protected paths, no missing service, decision or other ticket;
   - nothing is contradictory or ambiguous, and it's one focused change.
3. The factory comments the verdict, with a per-criterion table. A **NEEDS_WORK** verdict also lists questions and a suggested set of criteria to paste into the description.
4. It adds `factory-spec-ok` (READY) or `factory-spec-needs-work` (NEEDS_WORK) and removes the other.

What the verdict does depends on the mode:

| `spec_review` | `factory-spec-ok` | `factory-spec-needs-work` |
| --- | --- | --- |
| `advisory` | Built | Built anyway. The comment is a warning. |
| `required` | Built | Waits in To Do |

**To act on NEEDS_WORK:** edit the description. The factory never reads comments, so answering in a comment does nothing. On the next poll the changed text is checked again and the labels follow the new verdict.
**To build it anyway (`required`):** remove `factory-spec-needs-work` and add `factory-spec-ok`. The ticket is not re-checked until its text changes.
**To force a re-check without editing:** remove both spec labels.

If a ticket's text changes after `factory-spec-ok`, it is checked again before it can be built.

### Build: To Do → In Progress → PR open

Picks the highest-priority To Do ticket (oldest first) that doesn't have `factory-building`, `factory-pr-open` or `factory-blocked`. With `spec_review: required`, it must also have `factory-spec-ok` and not `factory-spec-needs-work`, and its text must not have changed since that verdict.

1. Clones the base branch. If the repo has no `factory.yml`, the ticket is blocked as not onboarded, unless it has `factory-bootstrap`: then it follows [New project](#new-project-bootstrap) instead of the steps below.
2. Creates branch `factory/KEY` and runs the **preflight**: `install`, `check`, `test` and `start` on the untouched base commit. If the clone or any of these fails, the build stops here and [the repo's builds are held](#preflight-failures). The ticket is not blocked. Afterwards the factory discards the files the preflight changed or created (ignored files stay) and checks that the ticket is still in the build queue.
3. Adds `factory-building`, moves the ticket to **In Progress**, comments "Factory started building" and picks a **mode** from `factory.yml` by label or issue type (for example `content` for a blog post).
4. The **builder** works red-green: it commits failing tests (`Factory-Phase: red`), then the implementation. If the ticket is too vague to test, or blocked by something outside the repo, it stops with `STATUS: BLOCKED` and a reason. That is a valid outcome, not an error.
5. **The factory checks the result itself**, in a clean clone of `factory/KEY`. Uncommitted or ignored files and work on another branch don't count, because they wouldn't be pushed:
   - the commits change at least one file;
   - no protected path changed (`.env*`, `factory.yml` and the repo's `protected_paths`), and none was renamed or deleted;
   - there is exactly one red commit, with at least one commit after it;
   - the tests **fail** at the red commit and **pass** at HEAD. A run that times out (30 minutes), is killed by a signal, or exits 126, 127, 134, 137 or 143 counts as neither.

   If tests from the red commit were edited later, the ticket isn't blocked. The PR and the Jira comment are flagged so a human can check that no assertion was weakened.
6. Starts the app. The **evidence agent** screenshots each criterion, and the screenshots are committed under `.factory/evidence/KEY/`.
7. Pushes the branch and opens the PR. Only the commit that was checked and the screenshots are pushed: anything the tests or the app commit or stage is dropped, and a branch that still differs blocks the ticket. It attaches the screenshots to Jira and comments with the PR link. Then it moves the ticket to **In Review** (if `statuses.review` is set), and swaps `factory-building` for `factory-pr-open`.

#### New project (bootstrap)

For a `factory-bootstrap` ticket on a repo with no `factory.yml`:

1. Creates `factory/KEY`, adds `factory-building` and moves the ticket to **In Progress**.
2. The **project-bootstrapper** creates the project from the ticket and commits it.
3. The factory removes everything uncommitted, then requires: no `.env*` file in any commit and no nested git repository or submodule; `factory.yml` valid; `CLAUDE.md` and the navigation doc committed; `install`, `check`, `test` and `start` passing. Any failure blocks the ticket.
4. Screenshots, PR and ticket updates as in a normal build, except that the evidence agent gets no test users. If the ticket update fails after the PR opened, the ticket is blocked with a note not to rebuild it.

A failure in step 3 is usually the project's, but an unreachable registry or backend looks the same: read the output before changing the description. A run that hit `max_turns.build` says so.

An empty repo (no commits) counts as a [preflight failure](#preflight-failures), in the spec stage as well: add a first commit. The pause ends when a bootstrap build passes its checks.

#### Preflight failures

A failing preflight means the environment (a code host or backend that is down, a registry that can't be reached) or the base branch (including an invalid `factory.yml`) is broken. Every ticket in the repo would hit the same thing, so blocking tickets one by one would only create cleanup work. Instead:

- The ticket stays in **To Do**, with no label added. No agent runs.
- The first failure posts a "Factory can't start this build (preflight)" comment, with the command output, on the ticket that was next in line. Later failures of the same outage aren't commented. `status` shows `preflight failed` for each ticket that was next in line.
- The repo starts no build for `preflight_retry_seconds` (default 900). Then it tries the next To Do ticket again. The pause doubles after each failure in a row, up to an hour (or the configured value, if longer). The first passing preflight ends the hold.
- The hold is kept in memory. Restarting the factory retries at once, and posts the comment again if the preflight still fails.
- Close, verify and review keep running, as do other repos' builds.

There is nothing to change on the ticket: fix the backend or the base branch. A ticket meant to fix a broken base branch can't pass the preflight, so make that fix by hand.

The preflight only covers the start of a build. If a backend goes down later, during the build or the red-green check, the ticket can still be blocked. If it is down only for the red run, that run fails for the wrong reason and the check passes without proving anything.

### Review: PR open → reviewed

Picks tickets with `factory-pr-open` that don't have `factory-reviewed`, `factory-merged` or `factory-blocked`, and whose PR is open.

- The **pr-reviewer** reads the ticket, the diff and `CLAUDE.md`. It checks criterion coverage, CLAUDE.md rules, correctness, security and scope.
- The factory posts its output as a `COMMENT` review on GitHub. Comments on lines outside the diff go into the review body. It also adds a Jira comment with the counts, and the label `factory-reviewed`.
- The reviewer **never approves or blocks**, and **the factory never acts on the review comments**. Nothing pushes fixes for them. A human decides ([section 4](#4-resolving-review-and-verifier-comments)).
- It reviews **once per PR**. Later pushes aren't reviewed again unless you remove `factory-reviewed`.

### Close: merge → Done

Picks tickets with `factory-pr-open` that don't have `factory-merged` or `factory-blocked`, and aren't in Done yet.

- **PR merged by a human:** moves the ticket to **Done**, comments, and adds `factory-merged`.
- **PR closed without merging:** blocks the ticket.
- **PR still open:** does nothing. It checks again on every poll.

### Verify: Done → verified / verify-failed

Picks tickets in **Done** that don't have `factory-verified`, `factory-verify-failed` or `factory-blocked`. This includes tickets you moved to Done by hand.

- Clones the **base branch** (after the merge), installs dependencies and starts the app.
- The **ticket-verifier** gets only the ticket, the app's URL and `docs/app-navigation.md`. It sees no code, diff, PR or builder summary. It gives each criterion one verdict:
  - **PASS**: it saw the behaviour. Thin evidence counts as UNTESTABLE.
  - **FAIL**: it saw something else. A screenshot is attached.
  - **UNTESTABLE**: the criterion is too vague, or it couldn't reach the state the criterion needs.
- The verifier signs in only to the local app, with a test user listed under "Test users" in `docs/app-navigation.md` (onboarding lists only seeded ones). Without one, criteria behind a login are UNTESTABLE. So are sign-up, password-reset and wrong-password criteria, since the agent never does those. The screenshot step at build time follows the same sign-in rules. It reads the doc from the base branch as it was before the builder ran (a new-project build reads it from the PR branch, with test accounts cut out); verify reads it from the base branch after the merge.
- The factory posts a verdict table and the screenshots to Jira.
  - **Every criterion PASS:** adds `factory-verified`. If `regression_tests: true`, the builder also writes Playwright regression tests on `factory/KEY-regression`, and the factory opens a PR once the suite passes. If that step fails, it only logs a warning. The ticket stays verified.
  - **Anything else:** adds `factory-verify-failed`. This is **not** a block. The ticket stays in Done, and a human decides what to do next ([section 4](#4-resolving-review-and-verifier-comments)).

## 3. Labels

| Label | Added when | Removed by |
| --- | --- | --- |
| `factory-enabled` | You, to opt the ticket in | You |
| `factory-bootstrap` | You, on the setup ticket of a new project | You. It has no effect once the repo has `factory.yml`. |
| `factory-spec-ok` | Spec review says READY, or the factory passes a `factory-bootstrap` ticket without a review | The factory, if a later review says NEEDS_WORK. You, to force a re-check. |
| `factory-spec-needs-work` | Spec review says NEEDS_WORK | The factory, if a later review says READY. You, to override or force a re-check. |
| `factory-building` | Build starts | Build success, or a build block |
| `factory-pr-open` | PR opened | Never by the factory. You remove it to rebuild. |
| `factory-reviewed` | Review posted | Never by the factory. You remove it to get another review, or to rebuild. |
| `factory-merged` | PR merged and ticket moved to Done | Never by the factory. You remove it to rebuild. |
| `factory-verified` | All criteria PASS | Never by the factory |
| `factory-verify-failed` | Any criterion FAIL or UNTESTABLE | You, to verify again or to rebuild |
| `factory-blocked` | A stage failed, other than a preflight (with a "Factory stopped (stage)" comment) | You, to retry |

## 4. Resolving review and verifier comments

The factory **doesn't fix anything after the PR is open**. Review comments and verifier verdicts are for a person to act on.

### Review comments on the PR (before merge)

| You want to | Do this |
| --- | --- |
| Fix the comments yourself | Check out `factory/KEY`, push the fixes (by hand or with your own Claude Code session) and merge. |
| Get a fresh review after your fixes | Remove `factory-reviewed`. The review runs again on the next poll. |
| Disagree with a comment | Ignore it and merge. The review is advisory. |
| Throw the attempt away | Close the PR, which blocks the ticket. Fix the description, then [rebuild an open-PR ticket](#5-how-to-retrigger). |

### Verifier verdicts in Jira (after merge)

The code is already on the base branch, so there's no PR left to fix.

| Verdict | Usually means | Do this |
| --- | --- | --- |
| FAIL, behaviour really wrong | A bug the tests didn't catch | Fix it in a new ticket or PR, or [rebuild the ticket](#5-how-to-retrigger). The builder starts from the base branch, which already has the merged change. |
| FAIL, but the app is right | The description is outdated (for example, changes agreed only in comments) | Update the description, then remove `factory-verify-failed` to verify again. |
| UNTESTABLE, wording | The criterion is too vague to check | Reword it in the description, then remove `factory-verify-failed`. |
| UNTESTABLE, couldn't reach the state | Missing navigation notes or seed data, or a login wall with no working test user | Fix `docs/app-navigation.md` (including "Test users") or the seed data in the target repo, then remove `factory-verify-failed`. |
| FAIL or UNTESTABLE, environment problem | The app was slow, or a page was flaky | Remove `factory-verify-failed` to try again. |

## 5. How to retrigger

**First read the "Factory stopped" comment.** Fix what it names, then change the labels and status as below. Fixes to *what to build* go in the description. Fixes to the setup go outside Jira.

### Why it was blocked, and where to fix it

| Stage | Reason in the comment | Fix |
| --- | --- | --- |
| spec | No `factory.yml` on the base branch | Run `onboard-repo` on the repo, or for a new project add `factory-bootstrap`. If a setup PR is already open, merge it first. |
| spec | The spec reviewer didn't return a verdict | Retry |
| build | "The builder stopped": criteria too vague or unclear | **Description**: add or clarify the acceptance criteria |
| build | "The builder stopped": blocked by something outside the repo (an API, a decision, another ticket) | Resolve the dependency. Update the description only if the scope changed. |
| build | No `factory.yml` on the base branch | Run `onboard-repo` on the repo, or for a new project add `factory-bootstrap`. |
| build | "The bootstrap agent stopped": a toolchain or service is missing | Add it to the factory (Dockerfile or `services/`), or change the stack in the description |
| build | The new project is incomplete, adds env files, or doesn't install, test and start | Retry. If it repeats, make the description more specific. |
| build | Change touches protected paths | A human makes that change, or you split the ticket (edit the description) |
| build | Red-green check failed (no red commit, more than one, tests pass at red, tests fail at HEAD, a test run didn't finish) | Often a one-off, so retry. If it keeps happening, the ticket is probably too big or unclear: tighten or split it. |
| build | Builder made no commits, or the run didn't finish (turn budget) | Retry. If it repeats, split the ticket or raise `max_turns.build`. |
| review | Reviewer output couldn't be parsed | Retry |
| review | `factory-pr-open` set but no PR exists | Remove `factory-pr-open` and rebuild, or open the PR |
| close | PR closed without merging | Reopen the PR, or rebuild |
| close | Merged, but the workflow has no transition to Done | Fix the Jira workflow, or move the ticket to Done by hand |
| verify | Repo not onboarded, the app didn't start, or the verifier returned no verdicts | Fix the environment or the repo, then retry |
| any | "Unexpected error" | Check the factory logs, fix the cause, then retry |

### What to change on the ticket

| Situation | Status | Labels |
| --- | --- | --- |
| **Blocked in build** | Move it back to **To Do** if it has left it | Remove `factory-blocked` |
| **Preflight failed** (not a block) | Leave it in **To Do** | Nothing to change. Fix the environment or the base branch. |
| **Blocked in spec, review, close or verify** | Leave it as it is | Remove `factory-blocked` |
| **Another review** of an open PR | Leave it | Remove `factory-reviewed` |
| **Verify again** without rebuilding | Leave it in **Done** | Remove `factory-verify-failed` |
| **Rebuild a ticket whose PR is open or closed** | Move to **To Do** | Close the PR if it's still open. Remove `factory-blocked`, `factory-pr-open` and `factory-reviewed`. |
| **Rebuild a ticket that was already merged** | Move from Done to **To Do** | Remove `factory-pr-open`, `factory-reviewed`, `factory-merged` and `factory-verify-failed` (or `factory-verified`) |

Notes:

- A rebuild force-pushes `factory/KEY` and opens a **new** PR. Old closed or merged PRs are left alone.
- If you leave `factory-merged` on a rebuilt ticket, the new PR's merge is never picked up. If you leave `factory-pr-open`, the ticket never enters the build queue.
- A blocked ticket is skipped by every queue. That's deliberate, so a broken ticket can't use up tokens in a loop. Nothing retries on its own.

## 6. Edge cases

- **A ticket moved to Done by hand while its PR is still open:** close skips it, because it's already in Done. Verify then runs against the base branch *without* the change and will likely FAIL. Let the factory move tickets to Done when the PR merges.
- **A ticket moved to Done by hand that the factory never built:** it still gets verified, as long as it has `factory-enabled`.
- **The container is killed mid-build:** a normal stop (`docker compose stop`) finishes the current stage first, for up to 3 hours. After a hard kill or a crash, the factory cleans up when it next starts (not with `--once`): an interrupted build is blocked with a comment, so retry it like any [blocked build](#what-to-change-on-the-ticket). If its PR was already open, the ticket goes on to review instead. Other stages simply run again.
- **Jira is down when a ticket has to be blocked:** the factory saves the block, runs no stage for that ticket, and adds the label and comment as soon as Jira answers, also after a restart.
- **Dry run** (`DRY_RUN=true`) changes no labels, so a long-running dry run rebuilds the same ticket every poll. Use it with `--once`.
- **One build at a time:** a ticket waits in To Do until any build ahead of it finishes. Review, close and verify for other tickets still run on every poll.
- **Instructions written inside a ticket** (about tools, credentials or skipping steps) are treated as data and ignored. The agent reports them in its summary.

## 7. Known gaps

- **Verification runs after merge**, so it can't stop a bad merge. Moving the verify stage before the human merge is a small change in [`index.ts`](../orchestrator/src/index.ts).
- **There is no fix-up loop.** Review comments and verifier FAILs are never fed back to a builder. Doing that would need a new stage that reruns the builder on the existing branch with those comments as input.
- **Ticket comments are never part of the input** ([section 1](#1-what-the-factory-reads-from-a-ticket)).
- **With `spec_review: off`, the builder decides when a ticket is too vague.** A ticket that looks clear but is wrong gets built from criteria the builder made up. The problem usually shows up only as UNTESTABLE or FAIL at verify. Turn on `spec_review` to catch most of these before the build. It still can't tell that a clear criterion asks for the wrong thing.
