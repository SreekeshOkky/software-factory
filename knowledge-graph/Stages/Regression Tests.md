---
kind: concept
summary: "Optional follow-up PR that locks verified criteria into Playwright tests."
aliases:
  - "Regression-test PR"
  - "regression_tests"
tags:
  - "factory/concept"
source:
  - "orchestrator/src/stages/verify.ts"
  - "orchestrator/src/prompts.ts"
---

Optional follow-up PR that locks verified criteria into Playwright tests.

Off by default (`regression_tests: false` in [[Factory Config|factory.config.yml]]). After a fully passing [[Verify Stage]], the [[Ticket Builder]] writes end-to-end tests on `factory/KEY-regression` without changing application code. The factory then stops the app and, as in the [[Build Stage]], continues in a clean clone of that branch: no [[Protected Paths]] may have changed, and it installs and runs the suite itself. It opens a PR only if that passes, and pushes only the commit it checked ([[Token-Free Push]]).

A failure here is logged as a warning. The ticket stays verified.
