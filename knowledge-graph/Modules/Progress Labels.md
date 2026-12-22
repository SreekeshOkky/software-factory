---
kind: module
summary: "The factory-* labels that record how far a ticket has got."
aliases:
  - "labels.ts"
  - "LABELS"
  - "factory-spec-ok"
  - "factory-spec-needs-work"
  - "factory-building"
  - "factory-pr-open"
  - "factory-reviewed"
  - "factory-merged"
  - "factory-verified"
  - "factory-verify-failed"
tags:
  - "factory/module"
source:
  - "orchestrator/src/labels.ts"
---

The factory-* labels that record how far a ticket has got.

| Label | Added by | Removed by |
| --- | --- | --- |
| `factory-spec-ok` | [[Spec Stage]], READY | A later NEEDS_WORK; you, to force a re-check |
| `factory-spec-needs-work` | [[Spec Stage]], NEEDS_WORK | A later READY; you, to override or force a re-check |
| `factory-building` | [[Build Stage]] start | Build success or block |
| `factory-pr-open` | [[Build Stage]] end | You, to rebuild |
| `factory-reviewed` | [[Review Stage]] | You, for another review or a rebuild |
| `factory-merged` | [[Close Stage]] | You, to rebuild |
| `factory-verified` | [[Verify Stage]], all PASS | You, to rebuild |
| `factory-verify-failed` | [[Verify Stage]], any other result | You, to verify again or rebuild |
| `factory-blocked` | Any stage except a failed [[Preflight]], see [[Blocking and Retry]] | You, to retry |

You add `factory-enabled` yourself to opt a ticket in. Its name is set in [[Factory Config|factory.config.yml]]. You also add `factory-bootstrap`, on the setup ticket of a new project ([[Bootstrap Stage]]). If `factory-merged` stays on a rebuilt ticket, the new PR's merge is never picked up.

See [[Labels Are the Source of Truth]].
