---
kind: module
summary: "Proves the untouched base branch installs, passes its tests and starts before a builder runs."
aliases:
  - "preflight.ts"
  - "PreflightFailed"
  - "preflight_retry_seconds"
tags:
  - "factory/module"
source:
  - "orchestrator/src/preflight.ts"
depends_on:
  - "[[Red-Green Check]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Preflight Tests]]"
  - "[[Workspace Escape Tests]]"
---

Proves the untouched base branch installs, passes its tests and starts before a builder runs.

A failure means the environment or the base branch is broken, not the ticket. So `PreflightFailed` holds the repo's builds instead of [[Blocking and Retry|blocking the ticket]]:

- No agent runs, so no tokens are spent.
- The ticket stays in To Do with its labels unchanged. The first failure of an outage posts one comment.
- The repo's builds pause for `preflight_retry_seconds` (default 900). The pause doubles after each failure in a row, up to an hour or the configured value if that is longer.
- The hold is in memory, so a restart retries at once. Other stages and other repos carry on.

The holding logic is in [[Stage Context]]. The [[Build Stage]] runs the preflight, and the [[Bootstrap Stage]] reuses its steps with a different outcome.

> [!note] What it doesn't cover
> A backend that goes down later in the build can still block the ticket. If it is down only for the red run, that run fails for the wrong reason. A ticket meant to repair a broken base branch can't pass, so fix that by hand.
