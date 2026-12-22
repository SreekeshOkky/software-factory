---
kind: stage
summary: "Checks a To Do ticket's description before anything is built from it."
aliases:
  - "spec.ts"
  - "specStage"
  - "Spec review"
  - "spec_review"
tags:
  - "factory/stage"
source:
  - "orchestrator/src/stages/spec.ts"
depends_on:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Tracker Registry]]"
  - "[[Prompts]]"
  - "[[Repo Contract Loader]]"
  - "[[Workspace]]"
  - "[[Preflight]]"
  - "[[Stage Context]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Spec Review Tests]]"
---

Checks a To Do ticket's description before anything is built from it.

Runs only when `spec_review` in [[Factory Config|factory.config.yml]] is `advisory` or `required`. Fed by the `toSpec` queue in [[Work Queues]].

1. Skips a ticket it has already judged, unless its summary or description changed (compared by hash in the [[State Store]]).
2. Clones the base branch. A clone that fails holds the repo's builds, as in the [[Preflight]].
3. Runs the [[Ticket Spec Reviewer]], which can only read.
4. Comments the verdict with a table per criterion, and adds `factory-spec-ok` or `factory-spec-needs-work`.

| Mode | `factory-spec-ok` | `factory-spec-needs-work` |
| --- | --- | --- |
| `advisory` | Built | Built anyway |
| `required` | Built | Waits in To Do |

READY with no criteria, or with an untestable one, counts as NEEDS_WORK. A `factory-bootstrap` ticket on a repo without `factory.yml` passes without a review ([[Bootstrap Stage]]).

To act on NEEDS_WORK, edit the description ([[Ticket Description as Spec]]). To override it, swap the two labels. Next comes the [[Build Stage]].
