---
kind: agent
summary: "Implements one ticket with red-green TDD, and never pushes."
aliases:
  - "ticket-builder"
tags:
  - "factory/agent"
source:
  - "docker/claude-home/agents/ticket-builder.md"
---

Implements one ticket with red-green TDD, and never pushes.

| | |
| --- | --- |
| Runs in | The clone, on `factory/KEY` |
| Tools | Read, Edit, Write, Bash, Grep, Glob, Skill, Playwright, plus the tracker's MCP server if there is one |
| Model / turns | `opus` / 150 by default ([[Factory Config\|factory.config.yml]]) |
| Used by | [[Build Stage]], [[Regression Tests]] |

Rules: the repo's `CLAUDE.md` overrides its defaults, it must use the [[Red-Green Skill]], and it stays in scope. A ticket too vague to test ends with `STATUS: BLOCKED`, which is a valid outcome that leads to [[Blocking and Retry]].

> [!note] No `tools:` list in its frontmatter, on purpose
> A frontmatter list hides every MCP tool it doesn't name, and the tracker's servers vary. The stage passes `--tools` through the [[Agent Runner]] instead.

It starts only after the [[Preflight]] passes. Its limits come from [[Agent Deny Rules]], [[Protected Paths]] and the [[Trust Boundary]].
