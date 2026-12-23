---
kind: test
summary: "What gets checked is what gets pushed and reviewed, and no ticket is stranded."
aliases:
  - "build-checks.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/build-checks.test.ts"
tests:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Diff Helpers]]"
  - "[[GitHub Host]]"
  - "[[Poll Loop]]"
  - "[[Build Stage]]"
  - "[[Stage Context]]"
  - "[[Verify Stage]]"
  - "[[State Store]]"
  - "[[Workspace]]"
---

What gets checked is what gets pushed and reviewed, and no ticket is stranded.

Runs whole [[Build Stage|build]] and [[Regression Tests|regression-test]] stages with agents that leave work uncommitted, switch branches or hide a change to [[Protected Paths]], and with tests that move the branch or stage files. It also covers the [[Token-Free Push]] check, the uncut diff from the [[GitHub Host]], recovery after a kill, [[Blocking and Retry|blocking]] while the tracker is down, and stopping.
