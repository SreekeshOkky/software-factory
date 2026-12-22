---
kind: test
summary: "Agent output parsing, prompt contents and Claude arguments."
aliases:
  - "parsing.test.ts"
tags:
  - "factory/test"
source:
  - "orchestrator/test/parsing.test.ts"
tests:
  - "[[Agent Runner]]"
  - "[[GitHub Host]]"
  - "[[Prompts]]"
  - "[[Repo Contract Loader]]"
  - "[[Review Stage]]"
  - "[[Verify Stage]]"
---

Agent output parsing, prompt contents and Claude arguments.

Includes checks that the verifier's prompt mentions no code or PRs ([[Ticket Verifier]]), and that runs use strict MCP config with an allowlist.
