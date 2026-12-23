---
kind: module
summary: "Runs one headless Claude Code agent with an explicit tool allowlist."
aliases:
  - "claude.ts"
  - "runClaude"
tags:
  - "factory/module"
source:
  - "orchestrator/src/claude.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Process Execution]]"
  - "[[Logger]]"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Build Check Tests]]"
  - "[[Observability Tests]]"
  - "[[Parsing Tests]]"
  - "[[Preflight Tests]]"
  - "[[Workspace Escape Tests]]"
---

Runs one headless Claude Code agent with an explicit tool allowlist.

- Runs `claude -p --agent <name>` with `--strict-mcp-config`, `--allowedTools`, `--max-turns` and optionally `--tools` and `--model`.
- Sends the prompt on stdin, because diffs and tickets can exceed the argument size limit.
- Runs as the `agent` user through [[Process Execution]], with a 90-minute timeout.
- Streams every event to `/data/runs/<label>-<time>.jsonl` and logs one line per tool call ([[Volumes and Logs]]).
- Writes the MCP config to a temporary file and deletes it after the run.
- Reports how a run ended, for example that it ran out of turns.
- `lastJsonBlock` extracts the final JSON from a reply.

It runs the [[Ticket Spec Reviewer]], [[Project Bootstrapper]], [[Ticket Builder]], [[Evidence Capture]], [[PR Reviewer]] and [[Ticket Verifier]].
