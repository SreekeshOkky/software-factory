---
kind: infrastructure
summary: "Where state, logs, transcripts and clones live."
aliases:
  - "Observability"
  - "factory-data"
  - "factory-work"
  - "transcripts"
tags:
  - "factory/infrastructure"
source:
  - "docker-compose.yml"
  - "README.md"
---

Where state, logs, transcripts and clones live.

| Volume | Path | Holds |
| --- | --- | --- |
| `factory-data` | `/data` | `state.json` ([[State Store]]), `factory.log` ([[Logger]]), `runs/*.jsonl` ([[Agent Runner]]) |
| `factory-work` | `/work` | Clones; failed stages keep theirs |
| `agent-transcripts` | `/home/agent/.claude/projects` | Claude Code's own session files |
| `browsers` | `/ms-playwright` | Chromium builds |

For a quick overview use the [[Status Command]]. In Jira, labels and comments show the same progress ([[Progress Labels]]).
