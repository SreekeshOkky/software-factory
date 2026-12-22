---
kind: contract
summary: "The orchestrator's only machine-readable knowledge of a target repo."
aliases:
  - "Repo contract"
  - "per-repo config"
tags:
  - "factory/contract"
source:
  - "plugins/factory/skills/onboard-repo/templates/factory.yml.tmpl"
  - "orchestrator/src/repo.ts"
---

The orchestrator's only machine-readable knowledge of a target repo.

| Key | Meaning |
| --- | --- |
| `install` | Installs dependencies in a fresh clone |
| `check` | Optional static check, run before `test` |
| `test` | Decides red or green; must need no secrets or internet; a local [[Backend Services\|backend]] is fine |
| `start`, `port`, `ready_path` | Serves the production app, and where to poll until it answers |
| `navigation_doc` | Path to the [[App Navigation Doc]] |
| `protected_paths` | See [[Protected Paths]] |
| `commit_style` | Commit prefixes and trailer (default `Jira: {KEY}`) |
| `ticket_modes` | See [[Ticket Modes]]; `default` is required |

All four commands must work on the base branch, because the [[Preflight]] runs them before each build.

It is written by the [[Onboard Repo Skill]], or by the [[Project Bootstrapper]] for a new project, validated with zod by the [[Repo Contract Loader]], and always protected, so the builder can't change it. It must be a regular file, not a symlink ([[Safe File Access]]). The factory-wide counterpart is [[Factory Config|factory.config.yml]].
