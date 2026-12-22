---
kind: concept
summary: "Only a person merges, and the factory reacts to the result."
aliases:
  - "Human gate"
tags:
  - "factory/concept"
source:
  - "README.md"
  - "docs/ticket-lifecycle.md"
---

Only a person merges, and the factory reacts to the result.

The [[PR Reviewer]] never approves or blocks; its comments are advisory. You merge, and the [[Close Stage]] notices on the next poll. Closing the PR without merging blocks the ticket.

Nothing feeds review comments back to the builder, so you fix them on `factory/KEY` yourself or rebuild. That missing loop is listed in [[Known Gaps]].

The PR and ticket also flag any test from the red commit that was edited later, so check for weakened assertions before merging (see [[Red-Green Check]]).
