---
kind: decision
summary: "Screenshots are committed under .factory/evidence/KEY/ so the PR can show them."
aliases:
  - "Committed screenshots"
tags:
  - "factory/decision"
source:
  - "README.md"
  - "orchestrator/src/stages/publish.ts"
---

Screenshots are committed under .factory/evidence/KEY/ so the PR can show them.

GitHub has no API for uploading images. [[Publish PR]] commits what [[Evidence Capture]] produced, and `fileUrl` on the [[CodeHost Interface]] builds the link each host needs. They are also attached to the ticket through the [[Tracker Interface]]. They stay in git history after a merge, so seed only fake data.
