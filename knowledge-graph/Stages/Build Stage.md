---
kind: stage
summary: "Turns a To Do ticket into an open PR with checked tests and screenshots."
aliases:
  - "build.ts"
  - "buildStage"
tags:
  - "factory/stage"
source:
  - "orchestrator/src/stages/build.ts"
depends_on:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Tracker Registry]]"
  - "[[Logger]]"
  - "[[Preflight]]"
  - "[[Prompts]]"
  - "[[Red-Green Check]]"
  - "[[Repo Contract Loader]]"
  - "[[Safe File Access]]"
  - "[[Process Execution]]"
  - "[[Workspace]]"
  - "[[Stage Context]]"
  - "[[Bootstrap Stage]]"
  - "[[Publish PR]]"
  - "[[Spec Stage]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Build Check Tests]]"
  - "[[Spec Review Tests]]"
  - "[[Workspace Escape Tests]]"
---

Turns a To Do ticket into an open PR with checked tests and screenshots.

Fed by the `toBuild` queue in [[Work Queues]].

1. With `spec_review: required`, checks that the current text passed the [[Spec Stage]].
2. Makes a fresh clone with [[Workspace]] and reads the [[factory.yml Contract]] and [[App Navigation Doc]] before any repo code runs. Without `factory.yml`, a `factory-bootstrap` ticket goes to the [[Bootstrap Stage]] and any other is blocked.
3. Creates `factory/KEY` and runs the [[Preflight]] on the untouched base commit. A failure holds the repo's builds and leaves the ticket in To Do.
4. Checks that the ticket is still queued, then adds `factory-building`, moves it to In Progress and comments.
5. Picks a [[Ticket Modes|mode]] and runs the [[Ticket Builder]].
6. Kills what the agent left running and replaces the workspace with a clean clone of `factory/KEY`, so uncommitted files and work on another branch don't count.
7. Checks there that the commits change something, that no [[Protected Paths]] changed since the base commit recorded in step 3, and that the [[Red-Green Check]] passes.
8. Puts the branch back at the checked commit and hands over to [[Publish PR]] for screenshots, the push, the PR and the ticket update.

If tests from the red commit changed later, the PR and ticket say so; it isn't a block. Any other failure goes to [[Blocking and Retry]]. Next comes the [[Review Stage]].
