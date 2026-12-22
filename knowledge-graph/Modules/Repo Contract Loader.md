---
kind: module
summary: "Parses and validates a target repo's factory.yml."
aliases:
  - "repo.ts"
tags:
  - "factory/module"
source:
  - "orchestrator/src/repo.ts"
depends_on:
  - "[[Safe File Access]]"
  - "[[Tracker Registry]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Parsing Tests]]"
  - "[[Repo Contract Tests]]"
  - "[[Safe File Tests]]"
  - "[[Spec Review Tests]]"
---

Parses and validates a target repo's factory.yml.

Implements the [[factory.yml Contract]] as a zod schema, returns `null` when the repo isn't onboarded, and throws when the file is invalid. It also has `selectMode` ([[Ticket Modes]]) and `protectedViolations` ([[Protected Paths]]). For the [[Bootstrap Stage]], `bootstrapViolations` finds env files and `withoutTestUsers` cuts test accounts out of the navigation notes.
