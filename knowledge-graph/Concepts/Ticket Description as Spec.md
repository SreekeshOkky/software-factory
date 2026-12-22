---
kind: concept
summary: "Agents see only the ticket's summary and description."
aliases:
  - "Description is the specification"
tags:
  - "factory/concept"
source:
  - "docs/ticket-lifecycle.md"
  - "orchestrator/src/prompts.ts"
---

Agents see only the ticket's summary and description.

Comments, attachments, linked issues and history are never fetched. The [[Ticket Spec Reviewer]], [[Ticket Builder]], [[PR Reviewer]], [[Evidence Capture]] agent and [[Ticket Verifier]] all receive the same text through [[Prompts]].

- Put agreements made in comments into the description, or the verifier may FAIL correct behaviour.
- Answering a block in a comment does nothing. Edit the description.
- With `spec_review` on, the [[Spec Stage]] checks the description before the build, and checks it again whenever it changes.
- Write numbered, checkable acceptance criteria. Without them the builder and the verifier may each derive different ones.

With the Rovo option in [[Environment Variables]] on, the builder can look up comments, but nothing tells it to. The text is also treated as [[Untrusted Ticket Text]].
