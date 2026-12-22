---
kind: module
summary: "Registers code-host vendors and picks one per repo."
aliases:
  - "hosts/index.ts"
  - "CodeHosts"
tags:
  - "factory/module"
source:
  - "orchestrator/src/hosts/index.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Vendor Environment]]"
  - "[[Git Helpers]]"
  - "[[GitHub Host]]"
  - "[[CodeHost Interface]]"
tested_by:
  - "[[Code Host Tests]]"
---

Registers code-host vendors and picks one per repo.

`VENDORS` holds only [[GitHub Host|GitHub]] today. `inferHostType` works out the vendor from the git URL's hostname, so `host:` can be left out of [[Factory Config|factory.config.yml]]. To extend it, see [[Adding a Code Host]].
