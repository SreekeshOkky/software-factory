---
kind: infrastructure
summary: "Local git hook that refuses pushes to this repo's main branch."
aliases:
  - ".githooks/pre-push"
tags:
  - "factory/infrastructure"
source:
  - ".githooks/pre-push"
---

Local git hook that refuses pushes to this repo's main branch.

Turn it on once per clone:
```bash
git config core.hooksPath .githooks
```
It protects development of the factory itself, not target repos. For those, [[Token-Free Push]] allows only `factory/*` branches.
