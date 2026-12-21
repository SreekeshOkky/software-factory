---
kind: contract
summary: "Factory-wide settings: polling, statuses, models, turn budgets and the repo list."
aliases:
  - "factory.config.yml"
  - "factory-wide config"
tags:
  - "factory/contract"
source:
  - "factory.config.yml"
  - "README.md"
---

Factory-wide settings: polling, statuses, models, turn budgets and the repo list.

| Key | Default | Meaning |
| --- | --- | --- |
| `poll_interval_seconds` | 60 | Time between ticks of the [[Poll Loop]] |
| `preflight_retry_seconds` | 900 | First pause after a failed [[Preflight]] |
| `statuses.*` | required, `review` optional | Exact workflow status names |
| `enable_label` | `factory-enabled` | Opt-in label |
| `spec_review` | off | Turns on the [[Spec Stage]]: `advisory` or `required` |
| `max_turns.*` | spec 30, build 150, evidence 40, review 40, verify 60 | Turn budget per agent |
| `models.*` | spec sonnet, build opus, review opus, verify sonnet | Model per role |
| `regression_tests` | false | Turns on [[Regression Tests]] |
| `repos[]` | at least one | `name`, `git`, `base_branch`, `tracker`, `host` |

This repo's file sets `spec_review: required`. One repo is registered today: `portfolio`, with tickets from Jira project `KAN`. `host` is inferred for github.com URLs. The file is mounted read-only, so an edit needs only a restart. The [[Factory Config Loader]] parses it. Per-repo settings live in the [[factory.yml Contract]].
