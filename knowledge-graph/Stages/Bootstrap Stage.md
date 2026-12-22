---
kind: stage
summary: "Sets up a brand-new project from one ticket, instead of onboarding a repo first."
aliases:
  - "bootstrap.ts"
  - "bootstrapStage"
  - "New project"
  - "factory-bootstrap"
tags:
  - "factory/stage"
source:
  - "orchestrator/src/stages/bootstrap.ts"
depends_on:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Tracker Registry]]"
  - "[[Process Execution]]"
  - "[[Logger]]"
  - "[[Preflight]]"
  - "[[Prompts]]"
  - "[[Red-Green Check]]"
  - "[[Repo Contract Loader]]"
  - "[[Safe File Access]]"
  - "[[Workspace]]"
  - "[[Stage Context]]"
  - "[[Publish PR]]"
tested_by:
  - "[[Bootstrap Tests]]"
---

Sets up a brand-new project from one ticket, instead of onboarding a repo first.

The [[Build Stage]] hands over to it when a ticket has the `factory-bootstrap` label and the repo has no `factory.yml`. The repo needs at least one commit.

1. Creates `factory/KEY`, adds `factory-building` and moves the ticket to In Progress.
2. Runs the [[Project Bootstrapper]].
3. Deletes everything uncommitted, then checks the commits:
   - no commit touches an `.env*` file;
   - no nested git repository or submodule;
   - `factory.yml` is valid, and `CLAUDE.md` and the [[App Navigation Doc]] are committed;
   - `install`, `check`, `test` and `start` pass. This reuses the [[Preflight]] code, but here a failure [[Blocking and Retry|blocks the ticket]].
4. Continues with [[Publish PR]]. The screenshot agent gets the notes with any test accounts cut out, because no human has reviewed them yet.

There is no spec review and no [[Red-Green Check]], since there is nothing to check against.

> [!warning] Review the PR carefully
> Its `factory.yml` runs for every later ticket. Its commands have already run once, as the `agent` user, before your review ([[Trust Boundary]]).
