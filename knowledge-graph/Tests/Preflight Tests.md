---
kind: test
summary: "Preflight failures, build holds and command timeouts."
aliases:
  - "preflight.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/preflight.test.ts"
tests:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Process Execution]]"
  - "[[Poll Loop]]"
  - "[[Preflight]]"
  - "[[Stage Context]]"
  - "[[State Store]]"
---

Preflight failures, build holds and command timeouts.

Covers holding a repo's builds without blocking the ticket ([[Preflight]]), and which navigation notes the [[Evidence Capture]] agent gets.
