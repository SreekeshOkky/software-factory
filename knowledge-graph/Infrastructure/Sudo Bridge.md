---
kind: infrastructure
summary: "The single command the factory user may run as the agent user."
aliases:
  - "agent-exec"
  - "sudoers-factory"
tags:
  - "factory/infrastructure"
source:
  - "docker/agent-exec"
  - "docker/sudoers-factory"
---

The single command the factory user may run as the agent user.

sudoers resets the environment and passes only the Claude token, a few tool settings and the git identity. `agent-exec` sets `umask 002`, so the factory can read results and delete clones, then runs the command.

[[Process Execution]] calls it. It is the core of the [[Trust Boundary]].
