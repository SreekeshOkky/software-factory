---
kind: module
summary: "Logs to the console and to /data/factory.log."
aliases:
  - "log.ts"
  - "factory.log"
tags:
  - "factory/module"
source:
  - "orchestrator/src/log.ts"
tested_by:
  - "[[Workspace Escape Tests]]"
---

Logs to the console and to /data/factory.log.

The file copy survives container recreation. If it can't be written, for example outside the container, the console still works. See [[Volumes and Logs]].
