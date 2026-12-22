---
kind: decision
summary: "Stages run one after another, with at most one build per repo per tick."
aliases:
  - "One ticket at a time"
tags:
  - "factory/decision"
source:
  - "README.md"
  - "orchestrator/src/index.ts"
---

Stages run one after another, with at most one build per repo per tick.

Previews share state: one dev-server port, one set of QA data and one instance of each [[Backend Services|backend stack]]. Running one stage at a time also lets [[Workspace]] stop the app by killing every process of the `agent` user, because no agent is running at that moment.

The [[Poll Loop]] enforces the order. The cost is throughput, listed in [[Known Gaps]].
