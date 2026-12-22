---
kind: module
summary: "CLI that shows where every ticket is."
aliases:
  - "status.ts"
  - "status"
tags:
  - "factory/module"
source:
  - "orchestrator/src/status.ts"
depends_on:
  - "[[State Store]]"
tested_by:
  - "[[Observability Tests]]"
---

CLI that shows where every ticket is.

```bash
docker compose exec factory status KAN-4
```
Without a key it prints one line per ticket: RUNNING, BLOCKED or idle, stage and step, age, cost and PR. With a key it prints the full timeline. It reads only the file written by the [[State Store]].
