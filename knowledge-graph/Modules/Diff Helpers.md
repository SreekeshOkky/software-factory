---
kind: module
summary: "Decides which review comments can be posted inline."
aliases:
  - "diff.ts"
  - "splitComments"
tags:
  - "factory/module"
source:
  - "orchestrator/src/hosts/diff.ts"
depends_on:
  - "[[CodeHost Interface]]"
tested_by:
  - "[[Build Check Tests]]"
  - "[[Regression Fix Tests]]"
---

Decides which review comments can be posted inline.

Parses a unified diff into the new-side lines a host accepts (added and context lines), then splits comments into inline ones and ones folded into the summary. Any [[CodeHost Interface|code host]] can use it, and [[GitHub Host]] does. The input comes from the [[PR Reviewer]].
