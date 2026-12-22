---
kind: module
summary: "The factory's own proof that tests failed before the change and pass after it."
aliases:
  - "redgreen.ts"
  - "checkRedGreen"
  - "TDD check"
tags:
  - "factory/module"
source:
  - "orchestrator/src/redgreen.ts"
tested_by:
  - "[[Red-Green Tests]]"
depends_on:
  - "[[Process Execution]]"
---

The factory's own proof that tests failed before the change and pass after it.

It requires:
1. exactly one commit with `Factory-Phase: red`;
2. at least one commit after it;
3. `check && test` **failing** at the red commit;
4. `check && test` **passing** at HEAD.

A run that timed out, was killed by a signal or exited 126, 127, 134, 137 or 143 counts as neither a pass nor a failure, so the check is rejected.

Dependencies are reinstalled at both commits. Its git and test operations are passed in, so it can be unit-tested without a repo. The [[Build Stage]] supplies the real ones from [[Workspace]] and turns a failure into [[Blocking and Retry|a block]].

The builder's side of this deal is the [[Red-Green Skill]]. The [[Preflight]] uses the same rule for unfinished runs. The file also has `section` and `agentStatus`, which parse the builder's reply.
