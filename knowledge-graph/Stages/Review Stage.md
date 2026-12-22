---
kind: stage
summary: "Runs the review agent once per PR and posts its comments."
aliases:
  - "review.ts"
  - "reviewStage"
tags:
  - "factory/stage"
source:
  - "orchestrator/src/stages/review.ts"
depends_on:
  - "[[Agent Runner]]"
  - "[[Factory Config Loader]]"
  - "[[Code Host Registry]]"
  - "[[Tracker Registry]]"
  - "[[Prompts]]"
  - "[[Safe File Access]]"
  - "[[Workspace]]"
  - "[[Stage Context]]"
tested_by:
  - "[[Parsing Tests]]"
  - "[[Workspace Escape Tests]]"
---

Runs the review agent once per PR and posts its comments.

Fed by the `toReview` queue in [[Work Queues]].

1. Finds the PR for `factory/KEY`. It returns quietly if the PR isn't open, because the [[Close Stage]] handles that.
2. Clones the PR branch and writes the diff to a file with [[Safe File Access]].
3. Runs the [[PR Reviewer]] with read-only tools. If the diff adds `factory.yml`, the prompt adds checks for a [[Bootstrap Stage|new project]].
4. Parses the last JSON block, dropping malformed comments.
5. Posts a comment-only review through the [[CodeHost Interface]]. Comments outside the diff go into the body ([[Diff Helpers]]).
6. Comments the counts on the ticket and adds `factory-reviewed`.

Remove `factory-reviewed` to get another review. The PR then waits at the [[Human Merge Gate]].
