---
kind: skill
summary: "The commit sequence the builder must follow and the factory checks."
aliases:
  - "red-green"
tags:
  - "factory/skill"
source:
  - "docker/claude-home/skills/red-green/SKILL.md"
---

The commit sequence the builder must follow and the factory checks.

0. **Understand:** read `CLAUDE.md`, `factory.yml`, the ticket and the [[Ticket Modes|mode recipe]].
1. **Red:** at least one failing test per criterion, committed alone with `Factory-Phase: red`. Exactly one commit gets that trailer.
2. **Green:** the smallest implementation, full suite passing, `Factory-Phase: green`.
3. **Refactor:** optional, suite stays green, `Factory-Phase: refactor`.

It forbids weakening existing tests, skipping tests, rewriting the red commit, and committing under `.factory/`. The [[Ticket Builder]] uses it, and the [[Red-Green Check]] verifies the result.
