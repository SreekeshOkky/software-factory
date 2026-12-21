---
kind: agent
summary: "Reviews the PR against the ticket and CLAUDE.md, and returns JSON."
aliases:
  - "pr-reviewer"
tags:
  - "factory/agent"
source:
  - "docker/claude-home/agents/pr-reviewer.md"
---

Reviews the PR against the ticket and CLAUDE.md, and returns JSON.

| | |
| --- | --- |
| Runs in | A clone of the PR branch |
| Tools | Read, Grep, Glob |
| Model / turns | `opus` / 40 by default |
| Used by | [[Review Stage]] |

It checks, in order: a meaningful test per criterion, `CLAUDE.md` rules, correctness, security, and scope. It comments on any change to the test users in the [[App Navigation Doc]]. It returns a summary, a criteria-coverage table and line comments with a severity. The factory posts them; the agent can't. It never approves, which leaves the decision at the [[Human Merge Gate]].
