---
kind: agent
summary: "Screenshots each acceptance criterion in the running app."
aliases:
  - "evidence-capture"
tags:
  - "factory/agent"
source:
  - "docker/claude-home/agents/evidence-capture.md"
---

Screenshots each acceptance criterion in the running app.

| | |
| --- | --- |
| Runs in | An empty screenshots directory |
| Tools | Playwright only |
| Model / turns | The `verify` model (`sonnet`) / 40 by default |
| Used by | [[Publish PR]] |

It names files `ac-<n>-<slug>.png` and adds a desktop and a mobile overview. It finds pages with the repo's [[App Navigation Doc]], read from the base branch before the build. It signs in only to the local app, with a test user listed there. In a [[Bootstrap Stage|new-project build]] it gets no test users. The output becomes [[Evidence in the PR Branch]].
