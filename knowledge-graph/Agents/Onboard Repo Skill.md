---
kind: skill
summary: "Surveys a target repo and writes the files the factory needs, as a PR."
aliases:
  - "onboard-repo"
  - "onboarding"
tags:
  - "factory/skill"
source:
  - "plugins/factory/skills/onboard-repo/SKILL.md"
  - "plugins/factory/.claude-plugin/plugin.json"
---

Surveys a target repo and writes the files the factory needs, as a PR.

```
/onboard-repo [path-to-repo] [--base <branch>] [--factory <path>] [--no-pr]
```

1. Surveys the repo's stack, conventions, tests, sync points and dangerous files.
2. Writes or merges `CLAUDE.md`, with only rules the repo already follows.
3. Decides where any backend runs: in the repo, in one of the [[Backend Services]], or in a new stack proposed as its own PR to the factory.
4. Adds a test harness if needed, using the [[Stack References]], and proves it can go red.
5. Writes the [[factory.yml Contract]] and the [[App Navigation Doc]].
6. Runs every `factory.yml` command as a self-check.
7. Opens a PR from `factory/onboard`, after asking.

Review that PR carefully: its commands run in the container ([[Trust Boundary]]) and its `CLAUDE.md` governs every ticket. A repo without `factory.yml` is [[Blocking and Retry|blocked]] as not onboarded. A brand-new project can skip onboarding and use the [[Bootstrap Stage]]. The skill ships as the `factory` plugin and is also copied into the [[Container Image]].
