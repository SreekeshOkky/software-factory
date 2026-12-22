---
kind: module
summary: "The shared end of every build: screenshots, push, PR and ticket update."
aliases:
  - "publish.ts"
  - "publishPr"
tags:
  - "factory/module"
source:
  - "orchestrator/src/stages/publish.ts"
depends_on:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Tracker Registry]]"
  - "[[Logger]]"
  - "[[Prompts]]"
  - "[[Red-Green Check]]"
  - "[[Repo Contract Loader]]"
  - "[[Safe File Access]]"
  - "[[Workspace]]"
  - "[[Stage Context]]"
---

The shared end of every build: screenshots, push, PR and ticket update.

Used by the [[Build Stage]] and the [[Bootstrap Stage]].

It is told which commit the factory's checks passed on, and pushes only that and the screenshots.

1. Starts the app and runs [[Evidence Capture]]. If the agent doesn't finish, the PR says so instead of failing.
2. Copies the screenshots with [[Safe File Access]], puts the branch back at the checked commit, because the tests or the app may have committed or staged something, and commits the screenshots on top ([[Evidence in the PR Branch]]), with git hooks turned off.
3. Pushes ([[Token-Free Push]]) and opens the PR through the [[CodeHost Interface]].
4. Attaches the screenshots, moves the ticket to In Review, comments, and swaps `factory-building` for `factory-pr-open`.

If the ticket update fails after the PR is open, the ticket is blocked with a note not to rebuild it, and gets `factory-pr-open` in the same step, because a rebuild would force-push over the PR.
