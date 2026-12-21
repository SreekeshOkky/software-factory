---
kind: test
summary: "Every accept and reject path of the red-green check."
aliases:
  - "redgreen.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/redgreen.test.ts"
tests:
  - "[[Red-Green Check]]"
---

Every accept and reject path of the red-green check.

Missing or repeated red commits, no implementation, tests passing at red, tests failing at HEAD, runs that never finished, and parsing of the builder's status.
