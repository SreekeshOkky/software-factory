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
---

Fresh clones, dependency installs, test runs, pushes and the running app.

- `freshClone`: the factory clones from the host with the token, then the agent clones that copy without it.
- `pushBranch`: see [[Token-Free Push]].
- `install`: 20-minute limit. Also installs Chromium if the repo has its own Playwright, and fails if that fails.
- `runTests`: runs `check && test`, 30-minute limit.
- `resetTree`: drops what the repo's commands left behind after the [[Preflight]]. Ignored files stay.
- `redCommits`, `changedFiles`: git facts for the [[Red-Green Check]] and [[Protected Paths]].
- `startApp`: runs `start` as the agent and waits up to 5 minutes for `ready_path`. Stopping it kills all of the agent user's processes, which is safe because of [[Strictly Sequential]].

Every stage that needs code gets a fresh clone, so leftovers can't leak from one to the next. This is where most of the [[Trust Boundary]] is applied.
