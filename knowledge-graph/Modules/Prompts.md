---
kind: module
summary: "Builds each agent's prompt with only what its job needs."
aliases:
  - "prompts.ts"
tags:
  - "factory/module"
source:
  - "orchestrator/src/prompts.ts"
depends_on:
  - "[[Tracker Registry]]"
  - "[[Repo Contract Loader]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Parsing Tests]]"
  - "[[Spec Review Tests]]"
---

Builds each agent's prompt with only what its job needs.

| Prompt | Agent gets |
| --- | --- |
| `specPrompt` | Ticket, mode name, navigation doc path, [[Protected Paths]] |
| `bootstrapPrompt` | Ticket, base branch, commit trailer |
| `buildPrompt` | Ticket, [[Ticket Modes\|mode recipe]], repo commands, commit style, [[Protected Paths]] |
| `evidencePrompt` | Ticket, app URL, [[App Navigation Doc]] |
| `reviewPrompt` | Ticket, diff path, PR URL; extra checks if the PR sets up a new project |
| `verifyPrompt` | Ticket, app URL, navigation notes; nothing about code |
| `regressionPrompt` | Ticket, test command, app URL |

All of them wrap the ticket as [[Untrusted Ticket Text]].
