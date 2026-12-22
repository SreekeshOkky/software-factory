---
kind: infrastructure
summary: "Claude Code permission rules that every agent runs under."
aliases:
  - "claude-home settings"
  - "settings.json"
tags:
  - "factory/infrastructure"
source:
  - "docker/claude-home/settings.json"
---

Claude Code permission rules that every agent runs under.

Denies `git push`, `gh`, `npm publish`, `vercel`, and reading `.env*` in the working directory or `~/.claude.json`. It is a second layer: the [[Trust Boundary]] means the agent has no code-host token to push with anyway. Mostly relevant to the [[Ticket Builder]] and [[Project Bootstrapper]], the only agents with Bash.
