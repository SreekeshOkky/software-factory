---
kind: module
summary: "Registers tracker vendors and picks one per repo."
aliases:
  - "trackers/index.ts"
  - "Trackers"
tags:
  - "factory/module"
source:
  - "orchestrator/src/trackers/index.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Progress Labels]]"
  - "[[Vendor Environment]]"
  - "[[Jira Tracker]]"
  - "[[Tracker Interface]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Spec Review Tests]]"
  - "[[Tracker Registry Tests]]"
---

Registers tracker vendors and picks one per repo.

`VENDORS` holds only [[Jira Tracker|Jira]] today. `Trackers.route` works out which configured repo a ticket belongs to, comparing only repos on the same tracker. To extend it, see [[Adding a Tracker]].
