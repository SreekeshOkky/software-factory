---
kind: stage
summary: "Moves a ticket to Done after a human merges its PR."
aliases:
  - "close.ts"
  - "closeStage"
tags:
  - "factory/stage"
source:
  - "orchestrator/src/stages/close.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Tracker Registry]]"
  - "[[Workspace]]"
  - "[[Stage Context]]"
---

Moves a ticket to Done after a human merges its PR.

Fed by the `toClose` queue in [[Work Queues]]. It runs first in every tick and stays quiet in the log and state, because it polls while a PR waits.

| PR state | Result |
| --- | --- |
| Open, or none found | Nothing; checks again next poll |
| Merged | Ticket to Done, comment, `factory-merged` |
| Closed without merging | [[Blocking and Retry\|Blocked]] |
| Merged, but no transition to Done | [[Blocking and Retry\|Blocked]] |

It follows the [[Human Merge Gate]] and makes the ticket eligible for the [[Verify Stage]].
