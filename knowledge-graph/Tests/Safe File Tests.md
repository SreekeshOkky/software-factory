---
kind: test
summary: "Refusing symlinks, special files and paths out of the workspace."
aliases:
  - "safe-fs.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/safe-fs.test.ts"
tests:
  - "[[Repo Contract Loader]]"
  - "[[Safe File Access]]"
---

Refusing symlinks, special files and paths out of the workspace.

Unit tests for reading, writing and copying screenshots through [[Safe File Access]].
