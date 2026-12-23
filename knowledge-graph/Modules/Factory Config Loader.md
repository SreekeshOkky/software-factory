---
kind: module
summary: "Parses and validates factory.config.yml and the runtime paths."
aliases:
  - "config.ts"
tags:
  - "factory/module"
source:
  - "orchestrator/src/config.ts"
depends_on:
  - "[[Code Host Registry]]"
  - "[[Tracker Registry]]"
  - "[[Progress Labels]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Build Check Tests]]"
  - "[[Code Host Tests]]"
  - "[[Preflight Tests]]"
  - "[[Repo Contract Tests]]"
  - "[[Spec Review Tests]]"
  - "[[Jira Tracker Tests]]"
  - "[[Tracker Registry Tests]]"
  - "[[Workspace Escape Tests]]"
---

Parses and validates factory.config.yml and the runtime paths.

Validates [[Factory Config|factory.config.yml]] with zod, then asks each vendor to validate its own `tracker` or `host` options. It also:
- reads the older `jira: { project }` form as a `tracker` block;
- infers `host` from known hostnames;
- rejects duplicate repo names.

Credentials aren't read here. Each vendor reads its own through [[Vendor Environment]].
