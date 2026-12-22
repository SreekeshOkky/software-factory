---
kind: concept
summary: "Stage failures stop the ticket with a reason, and only a human restarts it."
aliases:
  - "factory-blocked"
  - "Blocked"
tags:
  - "factory/concept"
source:
  - "orchestrator/src/stages/context.ts"
  - "orchestrator/src/index.ts"
  - "docs/ticket-lifecycle.md"
---

Stage failures stop the ticket with a reason, and only a human restarts it.

A stage throws `Blocked` for an expected stop. The [[Poll Loop]] also catches `UnsafePath` ([[Safe File Access]]) and unexpected errors. All of them go through `block()` in [[Stage Context]]: it saves the block in the [[State Store]], adds `factory-blocked` and comments the reason on the ticket. Every [[Work Queues|queue]] skips blocked tickets, so a broken one can't burn tokens in a loop.

If the tracker is down, the [[Poll Loop]] finishes the block at a later poll, also after a restart. No stage runs for the ticket until its labels are set.

> [!note] The exception is a failed preflight
> It isn't the ticket's fault, so the repo's builds are held and retried, and the ticket isn't blocked. See [[Preflight]].

## Reasons
- **Spec:** no [[factory.yml Contract|factory.yml]], or no usable verdict.
- **Build:** no `factory.yml`, the [[Ticket Builder]] gave up or made no commits, [[Protected Paths|a protected path changed]], the [[Red-Green Check]] failed, a [[Bootstrap Stage|new project]] failed its checks, the branch changed after the checks, or the factory was killed during the build.
- **Review:** the review JSON couldn't be parsed, or the PR label is set but no PR exists.
- **Close:** the PR was closed without merging, or the workflow has no transition to Done.
- **Verify:** the repo isn't onboarded, the app didn't start, or the verifier returned no verdicts.

## Retrying
| Blocked in | Do this after fixing the cause |
| --- | --- |
| Build | Remove `factory-blocked` **and** move the ticket back to To Do if it has left it |
| Spec, review, close, verify | Remove `factory-blocked` |

If the comment says the PR was opened but the ticket update failed, don't rebuild: just remove the label ([[Publish PR]]).

A FAIL or UNTESTABLE verdict is not a block. It adds `factory-verify-failed` instead (see [[Verify Stage]]). A failed [[Regression Tests]] run is only logged.
