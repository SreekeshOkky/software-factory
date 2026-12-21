---
kind: concept
summary: "The tracker queries that decide which tickets each stage sees."
aliases:
  - "toClose"
  - "toVerify"
  - "toReview"
  - "toBuild"
  - "toSpec"
tags:
  - "factory/concept"
source:
  - "orchestrator/src/trackers/types.ts"
  - "orchestrator/src/trackers/jira/index.ts"
---

The tracker queries that decide which tickets each stage sees.

Every queue is limited to the repo's scope and the `enable_label` from [[Factory Config|factory.config.yml]], and skips tickets labelled `factory-blocked`.

| Queue | Feeds | Matches | Order |
| --- | --- | --- | --- |
| `toClose` | [[Close Stage]] | `factory-pr-open`, not `factory-merged`, status not done | any |
| `toVerify` | [[Verify Stage]] | status done, not verified or verify-failed | oldest resolved first |
| `toReview` | [[Review Stage]] | `factory-pr-open`, not reviewed or merged | least recently updated first |
| `toSpec` | [[Spec Stage]] | status todo, not building or PR-open; only used when `spec_review` is on | highest priority, then oldest |
| `toBuild` | [[Build Stage]] | status todo, not building or PR-open; with `spec_review: required`, also `factory-spec-ok` and not `factory-spec-needs-work` | highest priority, then oldest |

`toBuild` isn't read while the repo's builds are held after a failed [[Preflight]]. The [[Build Stage]] checks again that the ticket is still queued after the preflight, because that can take a long time.

The queues are defined by the [[Tracker Interface]]. [[Jira Tracker]] implements them as JQL in `jqlFor`.

> [!warning] Highest-risk part of a new tracker
> A ticket that keeps matching `toBuild` is rebuilt every poll and burns tokens. See [[Adding a Tracker]].
