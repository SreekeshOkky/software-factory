---
kind: stage
summary: "Checks each acceptance criterion in a real browser on the merged base branch."
aliases:
  - "verify.ts"
  - "verifyStage"
tags:
  - "factory/stage"
source:
  - "orchestrator/src/stages/verify.ts"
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
tested_by:
  - "[[Build Check Tests]]"
  - "[[Parsing Tests]]"
  - "[[Workspace Escape Tests]]"
---

Checks each acceptance criterion in a real browser on the merged base branch.

Fed by the `toVerify` queue in [[Work Queues]].

1. Clones the base branch, reads the [[App Navigation Doc]], installs dependencies and starts the app with [[Workspace]].
2. Runs the [[Ticket Verifier]] from an empty screenshots directory, so it can't see code.
3. If everything passes and `regression_tests` is on, writes [[Regression Tests]].
4. Copies the screenshots with [[Safe File Access]] and posts them with a verdict table. If the copy fails, the verdicts are still posted.
5. Adds `factory-verified` if every criterion is PASS, otherwise `factory-verify-failed`.

`factory-verify-failed` is not a block: the ticket stays in Done and a human decides. Remove the label to verify again. No parseable verdicts at all is a [[Blocking and Retry|block]].

Why it runs this late: [[Verify After Merge]].
