---
kind: decision
summary: "The verifier checks the merged base branch, not a preview of the PR."
aliases:
  - "Verification on the base branch"
tags:
  - "factory/decision"
source:
  - "README.md"
  - "docs/ticket-lifecycle.md"
---

The verifier checks the merged base branch, not a preview of the PR.

This was requested behaviour. It means [[Verify Stage]] can't prevent a bad merge at the [[Human Merge Gate]]. The docs describe moving it before the gate as a small change in the [[Poll Loop]].
