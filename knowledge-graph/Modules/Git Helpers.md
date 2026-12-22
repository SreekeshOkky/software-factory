---
kind: module
summary: "Parses git URLs and passes git credentials through the environment."
aliases:
  - "git.ts"
  - "basicAuthGitEnv"
tags:
  - "factory/module"
source:
  - "orchestrator/src/hosts/git.ts"
tested_by:
  - "[[Code Host Tests]]"
---

Parses git URLs and passes git credentials through the environment.

`basicAuthGitEnv` sets an auth header and rewrites SSH URLs to HTTPS with `GIT_CONFIG_*` variables. No git config file holds the token and the container needs no SSH keys. This supports the [[Trust Boundary]] and the [[Token-Free Push]].
