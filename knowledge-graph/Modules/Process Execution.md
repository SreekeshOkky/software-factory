---
kind: module
summary: "Child-process helpers, and the switch to the agent user."
aliases:
  - "exec.ts"
  - "asAgent"
  - "run"
  - "must"
tags:
  - "factory/module"
source:
  - "orchestrator/src/exec.ts"
tested_by:
  - "[[Isolation Tests]]"
  - "[[Observability Tests]]"
  - "[[Preflight Tests]]"
  - "[[Workspace Escape Tests]]"
---

Child-process helpers, and the switch to the agent user.

`asAgent: true` runs a command through the [[Sudo Bridge]] with only the variables passed explicitly. Anything that runs repo code or model output must set it; that is the code side of the [[Trust Boundary]].

`run` keeps only the end of long output, 2 million characters unless told otherwise. `must`, whose output callers parse, throws on a non-zero exit and never cuts it, so a long file list can't hide a [[Protected Paths|protected path]].

When `AGENT_USER` is unset, as in local development and tests, commands run as the current user. A timeout kills the child and every process of the agent user. The result says whether the command timed out or was killed by a signal, which the [[Red-Green Check]] and [[Preflight]] rely on.
