---
kind: module
summary: "Entry point that drains the queues for each repo, one stage at a time."
aliases:
  - "index.ts"
  - "tick"
  - "orchestrator entry point"
tags:
  - "factory/module"
source:
  - "orchestrator/src/index.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Process Execution]]"
  - "[[Logger]]"
  - "[[Preflight]]"
  - "[[Safe File Access]]"
  - "[[State Store]]"
  - "[[Build Stage]]"
  - "[[Close Stage]]"
  - "[[Stage Context]]"
  - "[[Review Stage]]"
  - "[[Spec Stage]]"
  - "[[Verify Stage]]"
  - "[[Code Host Registry]]"
  - "[[Tracker Registry]]"
  - "[[Workspace]]"
tested_by:
  - "[[Build Check Tests]]"
  - "[[Preflight Tests]]"
  - "[[Workspace Escape Tests]]"
---

Entry point that drains the queues for each repo, one stage at a time.

Each `tick`, for each repo: finish any [[Blocking and Retry|block]] the tracker didn't accept earlier, then [[Close Stage|close]], [[Verify Stage|verify]], [[Review Stage|review]], [[Spec Stage|spec]] if it is on, then [[Build Stage|build]] at most one ticket. The tickets come from the [[Work Queues]].

- `runStage` reloads the ticket, skips it if it routes to another repo, and runs the stage.
- A `PreflightFailed` error holds the repo's builds ([[Preflight]]). Any other error becomes [[Blocking and Retry|a block]].
- Leftover agent processes are killed before and after each stage that does work ([[Trust Boundary]]).
- Clones are deleted after a success and kept after a failure for debugging.
- A failing tick for one repo is logged and doesn't stop the others.
- `--once` runs one tick. On `SIGTERM` it finishes the current stage, starts no other queued ticket, and exits.
- `recoverInterrupted` runs before each tick, but not with `--once`. It handles stages that a crash or kill cut short: a started build is blocked, or goes on to review if its PR was already open. Other stages simply run again.

Close and spec look at tickets on every tick, so they stay out of the log and state unless they do something. See [[Strictly Sequential]] for why nothing runs in parallel.
