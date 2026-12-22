---
kind: infrastructure
summary: "Container setup before the orchestrator starts."
aliases:
  - "entrypoint.sh"
tags:
  - "factory/infrastructure"
source:
  - "docker/entrypoint.sh"
---

Container setup before the orchestrator starts.

Refuses to start without a Claude credential, sets the git identity, and fixes volume permissions: `/data` private to `factory`, `/work` shared through the `work` group. Tracker and host credentials are checked later by the vendors that need them ([[Environment Variables]]).
