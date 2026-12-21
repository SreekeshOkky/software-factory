---
kind: test
summary: "Review-comment line mapping, Jira retries and retry hints."
aliases:
  - "fixes.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/fixes.test.ts"
tests:
  - "[[Diff Helpers]]"
  - "[[Jira Tracker]]"
  - "[[Stage Context]]"
---

Review-comment line mapping, Jira retries and retry hints.

Covers which diff lines accept comments, including the 422 rejection seen on KAN-4; network and 5xx retries without retrying 4xx; and the build-specific hint in [[Blocking and Retry]].
