---
kind: test
summary: "Host registry, inference, git URL helpers and credentials."
aliases:
  - "hosts.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/hosts.test.ts"
tests:
  - "[[Factory Config Loader]]"
  - "[[Git Helpers]]"
  - "[[Code Host Registry]]"
---

Host registry, inference, git URL helpers and credentials.

Checks that vendor keys match their ids, that `host` is inferred for GitHub URLs, that credentials travel only in the environment, and that only hosts in use need variables. See [[Adding a Code Host]].
