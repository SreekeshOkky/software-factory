---
kind: concept
summary: "One ticket's path from To Do to a verified feature."
aliases:
  - "How a ticket flows"
tags:
  - "factory/concept"
source:
  - "docs/ticket-lifecycle.md"
  - "README.md"
---

One ticket's path from To Do to a verified feature.

| Step | Trigger | Stage | Ticket status afterwards | Label added |
| --- | --- | --- | --- | --- |
| 1 | In To Do, if `spec_review` is on | [[Spec Stage]] | unchanged | `factory-spec-ok` or `factory-spec-needs-work` |
| 2 | In To Do with `factory-enabled` | [[Build Stage]] | In Review (or In Progress if no review status is set) | `factory-pr-open` |
| 3 | PR open | [[Review Stage]] | unchanged | `factory-reviewed` |
| 4 | You merge | [[Human Merge Gate]] | unchanged | none |
| 5 | PR merged | [[Close Stage]] | Done | `factory-merged` |
| 6 | In Done | [[Verify Stage]] | Done | `factory-verified` or `factory-verify-failed` |

A new project starts with a `factory-bootstrap` ticket, which takes the [[Bootstrap Stage]] at step 2.

A stage can end in [[Blocking and Retry|factory-blocked]] instead. A broken base branch or environment is different: the [[Preflight]] holds the repo's builds and leaves the ticket alone. The queues are in [[Work Queues]] and the labels in [[Progress Labels]].

> [!note] The processing order is not the lifecycle order
> Each tick of the [[Poll Loop]] runs **close, verify, review, spec, build**, so work already in flight moves before a new ticket starts.

## Edge cases
- Any `factory-enabled` ticket in Done gets verified, even one the factory never built.
- Moving a ticket to Done by hand while its PR is open makes [[Close Stage]] skip it, and [[Verify Stage]] then checks a base branch without the change.
- After a crash or hard kill mid-build, the next start [[Blocking and Retry|blocks]] the ticket, or lets it go on to review if its PR was already open.
