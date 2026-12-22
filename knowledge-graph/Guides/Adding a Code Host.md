---
kind: guide
summary: "How to support GitLab, Bitbucket or another code host."
aliases:
  - "adding-a-code-host"
tags:
  - "factory/guide"
source:
  - "docs/adding-a-code-host.md"
---

How to support GitLab, Bitbucket or another code host.

1. Create `orchestrator/src/hosts/<id>/index.ts` with a class that implements the [[CodeHost Interface]].
2. Export a `CodeHostVendor` with `id`, `name`, `hostnames`, `repoConfig` and `create`.
3. Add it to `VENDORS` in the [[Code Host Registry]].
4. Add tests next to the [[Code Host Tests]], and document its token and options.

Reuse the [[Diff Helpers]] and [[Git Helpers]]. Tokens must never reach the agent ([[Trust Boundary]]), only `factory/*` branches are pushed, and reviews only comment. The existing example is [[GitHub Host]].
