---
kind: module
summary: "Per-ticket memory in /data/state.json."
aliases:
  - "state.ts"
  - "state.json"
tags:
  - "factory/module"
source:
  - "orchestrator/src/state.ts"
depends_on:
  - "[[Logger]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Observability Tests]]"
  - "[[Preflight Tests]]"
  - "[[Spec Review Tests]]"
  - "[[Workspace Escape Tests]]"
---

Per-ticket memory in /data/state.json.

Keeps the branch, PR, red and green commits, accumulated cost, last error, current stage and step, the hash of the text last judged by the [[Spec Stage]], and a history. Writes go to a temporary file and are then renamed, so a crash can't leave half a file.

It holds details only: [[Labels Are the Source of Truth]]. The [[Status Command]] prints it, and it lives on the volume described in [[Volumes and Logs]].
