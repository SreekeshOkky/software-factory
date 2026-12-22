---
kind: agent
summary: "Judges each criterion in a browser without seeing any code."
aliases:
  - "ticket-verifier"
tags:
  - "factory/agent"
source:
  - "docker/claude-home/agents/ticket-verifier.md"
---

Judges each criterion in a browser without seeing any code.

| | |
| --- | --- |
| Runs in | An empty screenshots directory |
| Tools | Playwright only |
| Model / turns | `sonnet` / 60 by default |
| Used by | [[Verify Stage]] |

It gets the ticket, the app's URL and the [[App Navigation Doc]], and deliberately not the source, diff, PR or builder summary.

- **PASS:** it saw the behaviour, with evidence from after a reload for saved data.
- **FAIL:** it saw something else, with a screenshot.
- **UNTESTABLE:** the criterion is vague, the state is unreachable, or the evidence is thin.

It signs in only to the local app, with a test user from the navigation doc, and never signs up or resets a password. Criteria behind any other login are UNTESTABLE. Vague criteria are a [[Ticket Description as Spec|description problem]].
