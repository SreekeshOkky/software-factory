---
kind: test
summary: "JQL queues, markup conversion, transitions, paging and dry run."
aliases:
  - "tracker-jira.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/tracker-jira.test.ts"
tests:
  - "[[Factory Config Loader]]"
  - "[[Jira Tracker]]"
---

JQL queues, markup conversion, transitions, paging and dry run.

Protects the [[Work Queues]] rule that a ticket being built or with a PR is never rebuilt. It is the template for [[Adding a Tracker]].
