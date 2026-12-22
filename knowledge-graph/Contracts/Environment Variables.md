---
kind: contract
summary: "Credentials and runtime flags, checked only for the vendors in use."
aliases:
  - ".env"
tags:
  - "factory/contract"
source:
  - ".env.example"
  - "README.md"
---

Credentials and runtime flags, checked only for the vendors in use.

| Variable | Needed | Used by |
| --- | --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` | one of them | [[Agent Runner]], checked by the [[Entrypoint]] |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` | for Jira repos | [[Jira Tracker]] |
| `JIRA_ROVO_MCP`, `JIRA_ROVO_MCP_URL` | no | Rovo MCP server for the [[Ticket Builder]] |
| `GH_TOKEN` | for GitHub repos | [[GitHub Host]] |
| `GH_REVIEWER_TOKEN` | no, recommended | Reviews from a second account |
| `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL` | no | Commit identity |
| `COMPOSE_FILE` | no | Turns on [[Backend Services]] |
| `DRY_RUN` | no | [[Dry Run]] |

Outside the container, `FACTORY_CONFIG`, `DATA_DIR` and `WORK_DIR` override the default paths. Which user holds which token is in [[Trust Boundary]].
