---
kind: test
summary: "Whole stages run against workspaces that try to escape."
aliases:
  - "workspace-escape.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/workspace-escape.test.ts"
tests:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Process Execution]]"
  - "[[Poll Loop]]"
  - "[[Logger]]"
  - "[[Preflight]]"
  - "[[Safe File Access]]"
  - "[[Build Stage]]"
  - "[[Stage Context]]"
  - "[[Review Stage]]"
  - "[[Verify Stage]]"
  - "[[State Store]]"
---

Whole stages run against workspaces that try to escape.

Checks that stages don't follow links planted in a repo or by an agent. It protects the [[Trust Boundary]] beyond the unit level of the [[Safe File Tests]].
