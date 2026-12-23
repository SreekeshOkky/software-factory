---
kind: module
summary: "GitHub client that uses the gh CLI."
aliases:
  - "hosts/github"
  - "GitHub"
  - "gh"
tags:
  - "factory/module"
source:
  - "orchestrator/src/hosts/github/index.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Process Execution]]"
  - "[[Logger]]"
  - "[[Diff Helpers]]"
  - "[[Git Helpers]]"
  - "[[CodeHost Interface]]"
tested_by:
  - "[[Build Check Tests]]"
  - "[[Parsing Tests]]"
---

GitHub client that uses the gh CLI.

- `createPr` returns the open PR for a branch if there already is one, so a rebuild doesn't open a second.
- `diff` returns the PR's net change. It doesn't use `gh pr diff --patch`, which gives one patch per commit, with other line numbers and every screenshot embedded as text.
- `postReview` uses the reviewer token, because GitHub won't let authors review their own PR.
- One comment outside the diff makes GitHub reject the whole review with a 422, so those go into the body first ([[Diff Helpers]]). If it is still rejected, all comments go into the body.

Its tokens are in [[Environment Variables]].
