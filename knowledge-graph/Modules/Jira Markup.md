---
kind: module
summary: "Converts Markdown comments to Jira wiki markup."
aliases:
  - "markup.ts"
  - "mdToWiki"
tags:
  - "factory/module"
source:
  - "orchestrator/src/trackers/jira/markup.ts"
---

Converts Markdown comments to Jira wiki markup.

Handles headings, bold, inline and fenced code, links, bullets and tables. Used by `comment` in the [[Jira Tracker]].
