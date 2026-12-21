---
kind: module
summary: "The contract between the stages and any code host."
aliases:
  - "hosts/types.ts"
  - "CodeHost"
  - "PrInfo"
  - "CodeHostVendor"
tags:
  - "factory/module"
source:
  - "orchestrator/src/hosts/types.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Vendor Environment]]"
---

The contract between the stages and any code host.

`remote`, `findPr`, `createPr`, `diff`, `postReview`, `fileUrl` and `describe`. PR states are mapped to OPEN, CLOSED or MERGED. `postReview` may only comment, never approve ([[Human Merge Gate]]).

Implemented by [[GitHub Host]]. The pattern is described in [[Pluggable Vendors]], and the steps in [[Adding a Code Host]]. Its counterpart for tickets is the [[Tracker Interface]].
