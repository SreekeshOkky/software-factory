---
kind: decision
summary: "Tracker labels say which stage is next; local state only keeps details."
aliases:
  - "Label-driven state"
tags:
  - "factory/decision"
source:
  - "orchestrator/src/state.ts"
  - "orchestrator/src/labels.ts"
---

Tracker labels say which stage is next; local state only keeps details.

[[Progress Labels]] and the ticket status feed the [[Work Queues]], so a human can steer the factory from Jira by editing labels. The [[State Store]] keeps what labels can't hold: PR number, commits, cost, history and the hash of the text the [[Spec Stage]] last judged.
