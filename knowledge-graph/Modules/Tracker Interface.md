---
kind: module
summary: "The contract between the stages and any ticket tracker."
aliases:
  - "trackers/types.ts"
  - "Tracker"
  - "Issue"
  - "TrackerVendor"
tags:
  - "factory/module"
source:
  - "orchestrator/src/trackers/types.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Progress Labels]]"
  - "[[Vendor Environment]]"
---

The contract between the stages and any ticket tracker.

`find`, `getIssue`, `route`, `transitionTo`, `updateLabels`, `comment`, `attach`, `describe`, and the optional `agentMcpServers`. It also defines `Issue`, the ticket shape every stage and prompt reads, and the [[Work Queues]].

Implemented by [[Jira Tracker]]. The pattern is described in [[Pluggable Vendors]], and the steps in [[Adding a Tracker]]. Its counterpart for code is the [[CodeHost Interface]].
