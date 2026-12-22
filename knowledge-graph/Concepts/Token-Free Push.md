---
kind: concept
summary: "The agent's branch reaches the code host without the factory ever running git in the agent's repo."
aliases:
  - "git bundle push"
  - "pushBranch"
tags:
  - "factory/concept"
source:
  - "orchestrator/src/workspace.ts"
---

The agent's branch reaches the code host without the factory ever running git in the agent's repo.

1. The agent user exports its branch with `git bundle`, which is a plain file.
2. The factory fetches that bundle into a fresh repo in a private temporary directory.
3. It checks there that the branch is the commit its checks passed on, with at most one commit on top that adds only screenshots. Repo code ran after those checks and could have moved the branch.
4. The factory force-pushes from there, with credentials passed only as environment variables by the [[Git Helpers]].

Hooks or config planted in the agent's `.git` therefore never run with the token. `pushBranch` in [[Workspace]] refuses any branch that doesn't start with `factory/`, which is what makes the force push safe. This is part of the [[Trust Boundary]].
