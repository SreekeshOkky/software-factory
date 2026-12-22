---
kind: decision
summary: "Trackers and code hosts sit behind interfaces, so a new vendor is one folder and one registry line."
aliases:
  - "Vendor registry pattern"
tags:
  - "factory/decision"
source:
  - "orchestrator/src/vendor.ts"
  - "docs/adding-a-tracker.md"
  - "docs/adding-a-code-host.md"
---

Trackers and code hosts sit behind interfaces, so a new vendor is one folder and one registry line.

The two axes are independent: any tracker works with any host. Each registry ([[Tracker Registry]], [[Code Host Registry]]) creates one instance per vendor type in use, so only the vendors you use need credentials. [[Vendor Environment]] holds the shared parts.

Jira and GitHub are the only vendors today. Guides: [[Adding a Tracker]], [[Adding a Code Host]].
