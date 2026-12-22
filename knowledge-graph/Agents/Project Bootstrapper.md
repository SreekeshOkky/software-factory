---
kind: agent
summary: "Creates a new project from one ticket: the app, tests, CLAUDE.md, factory.yml and docs."
aliases:
  - "project-bootstrapper"
tags:
  - "factory/agent"
source:
  - "docker/claude-home/agents/project-bootstrapper.md"
---

Creates a new project from one ticket: the app, tests, CLAUDE.md, factory.yml and docs.

| | |
| --- | --- |
| Runs in | The clone of a new repo, on `factory/KEY` |
| Tools | Read, Edit, Write, Bash, Grep, Glob, Skill, Playwright |
| Model / turns | The `build` model and turns (`opus` / 150 by default) |
| Used by | [[Bootstrap Stage]] |

The ticket decides the stack. It follows the [[Onboard Repo Skill]]'s templates and [[Stack References]], but skips the survey, push and questions, because nobody can answer it.

It has Node 22, Python 3 and any enabled [[Backend Services|backend stack]]. If the ticket needs something else, it stops with `STATUS: BLOCKED`. It may write `factory.yml` but never an `.env*` file, `.env.example` included ([[Protected Paths]]).
