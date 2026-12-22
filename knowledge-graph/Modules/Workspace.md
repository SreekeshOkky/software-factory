---
kind: module
summary: "Fresh clones, dependency installs, test runs, pushes and the running app."
aliases:
  - "workspace.ts"
  - "freshClone"
  - "startApp"
tags:
  - "factory/module"
source:
  - "orchestrator/src/workspace.ts"
depends_on:
  - "[[Process Execution]]"
  - "[[Logger]]"
  - "[[Code Host Registry]]"
  - "[[Repo Contract Loader]]"
tested_by:
  - "[[Build Check Tests]]"
---

Fresh clones, dependency installs, test runs, pushes and the running app.

- `freshClone`: the factory clones from the host with the token, then the agent clones that copy without it.
- `keepOnlyCommitted`: replaces a workspace with a clean clone of the branch the agent committed, before the factory checks it.
- `restoreBranch`: puts a branch back at the commit that was checked.
- `pushBranch`: pushes only a commit that was checked, see [[Token-Free Push]].
- `install`: 20-minute limit. Also installs Chromium if the repo has its own Playwright, and fails if that fails.
- `runTests`: runs `check && test`, 30-minute limit.
- `resetTree`: drops what the repo's commands left behind, for example after the [[Preflight]]. Ignored files stay.
- `redCommits`, `changedFiles`: git facts for the [[Red-Green Check]] and [[Protected Paths]], relative to a commit recorded before the agent ran.
- `removeDir`: deletes a workspace, including the agent's files and read-only directories.
- `startApp`: runs `start` as the agent and waits up to 5 minutes for `ready_path`. Stopping it kills all of the agent user's processes, which is safe because of [[Strictly Sequential]].

Every stage that needs code gets a fresh clone, so leftovers can't leak from one to the next. This is where most of the [[Trust Boundary]] is applied.
