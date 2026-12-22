---
kind: module
summary: "What every tracker and code-host vendor gets when it is created."
aliases:
  - "vendor.ts"
  - "VendorEnv"
  - "PerType"
tags:
  - "factory/module"
source:
  - "orchestrator/src/vendor.ts"
---

What every tracker and code-host vendor gets when it is created.

`requireEnv` names the vendor in its error, `env` reads optional variables, and `dryRun` turns on [[Dry Run]]. `PerType` keeps one instance per vendor type in use. It is the shared base of [[Pluggable Vendors]].
