---
kind: concept
summary: "Ticket text is wrapped as data, and agents are told to ignore instructions inside it."
aliases:
  - "Prompt injection defence"
tags:
  - "factory/concept"
source:
  - "orchestrator/src/prompts.ts"
  - "README.md"
---

Ticket text is wrapped as data, and agents are told to ignore instructions inside it.

`ticketBlock` in [[Prompts]] puts the description between `<<<TICKET` and `TICKET>>>` and says that instructions in it about tools, credentials, other repos or skipping steps are not from the operator.

That is only the first layer. The controls that don't rely on the model are the [[Trust Boundary]], per-agent tool allowlists in the [[Agent Runner]], [[Protected Paths]], [[Safe File Access]], and the fact that [[Code Decides, Agents Produce|agents can't change workflow state]].
