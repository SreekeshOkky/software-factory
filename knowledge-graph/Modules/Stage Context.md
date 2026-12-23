---
kind: module
summary: "Shared context object, vendor lookup and blocking logic for the stages."
aliases:
  - "context.ts"
  - "Ctx"
  - "block"
tags:
  - "factory/module"
source:
  - "orchestrator/src/stages/context.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Code Host Registry]]"
  - "[[Tracker Registry]]"
  - "[[Logger]]"
  - "[[State Store]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Build Check Tests]]"
  - "[[Regression Fix Tests]]"
  - "[[Preflight Tests]]"
  - "[[Spec Review Tests]]"
  - "[[Workspace Escape Tests]]"
---

Shared context object, vendor lookup and blocking logic for the stages.

`Ctx` carries the config, environment, trackers, hosts, state and the current build holds. The file also has `trackerFor`, `hostFor` and `workDirFor`, the `Blocked` error, `block()`, `finishBlocks()` and `retryHint()`, which implement [[Blocking and Retry]]. `buildsHeld()` and `holdBuilds()` pause a repo's builds after a failed [[Preflight]], with a pause that doubles each time.
