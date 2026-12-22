---
kind: test
summary: "Tracker registry, config parsing and routing between trackers."
aliases:
  - "trackers.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/trackers.test.ts"
tests:
  - "[[Factory Config Loader]]"
  - "[[Tracker Registry]]"
---

Tracker registry, config parsing and routing between trackers.

Includes the older `jira:` config form, and requiring variables only for vendors in use.
