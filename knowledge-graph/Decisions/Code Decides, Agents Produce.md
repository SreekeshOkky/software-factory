---
kind: decision
summary: "Agents write code, comments and verdicts; TypeScript makes every workflow decision."
aliases:
  - "Agents never decide workflow state"
tags:
  - "factory/decision"
source:
  - "README.md"
  - "orchestrator/src/trackers/types.ts"
---

Agents write code, comments and verdicts; TypeScript makes every workflow decision.

Transitions, labels, comments, pushes and PRs go through the [[Tracker Interface]] and the [[CodeHost Interface]], which agents never call. Agent replies are parsed as data: JSON for the [[Ticket Spec Reviewer]], [[PR Reviewer]] and [[Ticket Verifier]], and a `STATUS:` line for the [[Ticket Builder]] and [[Project Bootstrapper]].

The consequence is that claims are checked, not believed. The [[Red-Green Check]] reruns the tests, and [[Protected Paths]] are compared with the real diff.
