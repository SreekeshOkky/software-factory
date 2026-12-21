---
kind: test
summary: "Agent commands go through sudo with only explicit variables."
aliases:
  - "isolation.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/isolation.test.ts"
tests:
  - "[[Process Execution]]"
---

Agent commands go through sudo with only explicit variables.

Unit-level check of the [[Trust Boundary]]. It checks the arguments used to start a command, not a running container.
