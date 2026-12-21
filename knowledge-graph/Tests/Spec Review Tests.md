---
kind: test
summary: "Spec review config, queues, parsing, comments and the build gate."
aliases:
  - "spec.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/spec.test.ts"
tests:
  - "[[Factory Config Loader]]"
  - "[[Prompts]]"
  - "[[Repo Contract Loader]]"
  - "[[Build Stage]]"
  - "[[Stage Context]]"
  - "[[Spec Stage]]"
  - "[[State Store]]"
  - "[[Jira Tracker]]"
  - "[[Tracker Registry]]"
---

Spec review config, queues, parsing, comments and the build gate.

Includes skipping work the [[Spec Stage]] already did, and the check that a ticket's text hasn't changed since its verdict.
