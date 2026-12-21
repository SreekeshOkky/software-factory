---
kind: infrastructure
summary: "GitHub Actions checks on this repo's PRs and main."
aliases:
  - "GitHub Actions"
  - "ci.yml"
  - "Dependabot"
tags:
  - "factory/infrastructure"
source:
  - ".github/workflows/ci.yml"
  - ".github/dependabot.yml"
---

GitHub Actions checks on this repo's PRs and main.

- **CI:** type check, unit tests and build for the orchestrator, plus validating the [[Backend Services]] compose files and building the [[Container Image]]. It runs on PRs and on pushes to `main`.
- **Knowledge graph:** checks these notes on PRs. See [[Updating the Knowledge Graph]].
- **Dependabot:** proposes dependency updates.

The [[Pre-Push Hook]] keeps changes going through PRs, so these checks see them first.
