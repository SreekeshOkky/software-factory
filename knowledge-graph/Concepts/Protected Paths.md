---
kind: concept
summary: "Globs the builder must not change; touching one blocks the ticket."
aliases:
  - "protected_paths"
tags:
  - "factory/concept"
source:
  - "orchestrator/src/repo.ts"
  - "orchestrator/src/stages/build.ts"
  - "orchestrator/src/stages/bootstrap.ts"
---

Globs the builder must not change; touching one blocks the ticket.

`.env`, `.env.*` (at any depth) and `factory.yml` are always protected. The repo adds its own globs in the [[factory.yml Contract]].

The one exception is a [[Bootstrap Stage|new-project build]], which writes `factory.yml`. Env files stay forbidden there, in every commit.

After the [[Ticket Builder]] finishes, the [[Build Stage]] lists the files that differ from the base commit, which it recorded before the agent ran, and `protectedViolations` in the [[Repo Contract Loader]] matches them with minimatch. A renamed file counts under both names. [[Regression Tests]] get the same check. A hit means [[Blocking and Retry|a block]]: a human makes that change, or you split the ticket.
