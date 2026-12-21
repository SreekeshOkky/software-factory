---
kind: agent
summary: "Judges whether a ticket is clear, buildable and checkable before the build."
aliases:
  - "ticket-spec-reviewer"
tags:
  - "factory/agent"
source:
  - "docker/claude-home/agents/ticket-spec-reviewer.md"
---

Judges whether a ticket is clear, buildable and checkable before the build.

| | |
| --- | --- |
| Runs in | A clone of the base branch |
| Tools | Read, Grep, Glob |
| Model / turns | `sonnet` / 30 by default |
| Used by | [[Spec Stage]] |

It checks that there are numbered criteria, that each names an outcome the [[Ticket Verifier]] can observe and reach, that the ticket fits the repo, that nothing is contradictory, and that it is one focused change.

It returns READY or NEEDS_WORK as JSON, with questions and suggested criteria to paste into the description. It can't edit the ticket; the factory comments for it.
