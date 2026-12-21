---
kind: module
summary: "Reads and writes workspace files without following symlinks out of the workspace."
aliases:
  - "safe-fs.ts"
  - "UnsafePath"
  - "snapshotPngs"
  - "readWorkspaceText"
tags:
  - "factory/module"
source:
  - "orchestrator/src/safe-fs.ts"
tested_by:
  - "[[Bootstrap Tests]]"
  - "[[Safe File Tests]]"
  - "[[Workspace Escape Tests]]"
---

Reads and writes workspace files without following symlinks out of the workspace.

A repo's commits and the `agent` user control what is in a workspace, and the factory can read things they must not. A symlink could otherwise point the factory at its own tokens or `/data`.

- `readWorkspaceText` / `readWorkspaceFile` refuse symlinks, hard-linked and special files, absolute paths and `..` out of the workspace.
- `writeWorkspaceFile` always creates a new file, and refuses a symlink in the directory path.
- `snapshotPngs` copies screenshots to a directory only the factory can write, and lists what it refused.

A refusal throws `UnsafePath`, which [[Blocking and Retry|blocks the ticket]]. It is used for `factory.yml` ([[Repo Contract Loader]]), the [[App Navigation Doc]], the review diff and screenshots. This is part of the [[Trust Boundary]].
