---
kind: guide
summary: "How to support another ticket tracker."
aliases:
  - "adding-a-tracker"
tags:
  - "factory/guide"
source:
  - "docs/adding-a-tracker.md"
---

How to support another ticket tracker.

1. Create `orchestrator/src/trackers/<id>/index.ts` with a class that implements the [[Tracker Interface]].
2. Export a `TrackerVendor` with `id`, `name`, `repoConfig` and `create`.
3. Add it to `VENDORS` in the [[Tracker Registry]].
4. Add tests, using [[Jira Tracker Tests]] as the template.
5. Document its variables ([[Environment Variables]]) and options ([[Factory Config|factory.config.yml]]).

Get the [[Work Queues]] right first, including the [[Spec Stage|spec gate]] on `toBuild`. Honour [[Dry Run]], retry with backoff, keep ticket keys path-safe, and treat ticket text as [[Untrusted Ticket Text]]. The existing example is [[Jira Tracker]].
