---
kind: test
summary: "New-project builds: routing, checks and what people are told."
aliases:
  - "bootstrap.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/bootstrap.test.ts"
tests:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Prompts]]"
  - "[[Preflight]]"
  - "[[Repo Contract Loader]]"
  - "[[Safe File Access]]"
  - "[[Bootstrap Stage]]"
  - "[[Build Stage]]"
  - "[[Stage Context]]"
  - "[[Spec Stage]]"
  - "[[State Store]]"
  - "[[Tracker Registry]]"
---

New-project builds: routing, checks and what people are told.

Covers what the [[Bootstrap Stage]] catches in the committed project, which tickets it takes, and the messages it posts.
