---
kind: infrastructure
summary: "Node 22 image with Claude Code, gh, Playwright and two Unix users."
aliases:
  - "Dockerfile"
  - "docker-compose.yml"
tags:
  - "factory/infrastructure"
source:
  - "Dockerfile"
  - "docker-compose.yml"
  - ".dockerignore"
---

Node 22 image with Claude Code, gh, Playwright and two Unix users.

- Includes `python3-venv` so Python repos can use a virtualenv.
- Installs the Claude Code CLI, Playwright MCP and a matching Chromium. Build args `CLAUDE_CODE_VERSION` and `PLAYWRIGHT_MCP_VERSION` pin versions.
- Creates the `factory` and `agent` users from the [[Trust Boundary]], and installs the [[Sudo Bridge]].
- Copies the agents, skills and [[Agent Deny Rules]] into the agent user's `~/.claude`, so they apply to every clone without being committed to it.
- Starts through tini and the [[Entrypoint]], then runs the [[Poll Loop]].

Docker waits up to 3 hours (`stop_grace_period`) for the current stage when the container is stopped or recreated. `docker compose kill` stops it at once, and the [[Poll Loop]] cleans up at the next start.

Backends run in separate containers ([[Backend Services]]). No ports are published: the app and the browser both run inside the container.

```bash
docker compose up -d --build && docker compose logs -f
```
