---
kind: concept
summary: "What the factory deliberately or currently does not do."
aliases:
  - "Known limits"
  - "Open questions"
tags:
  - "factory/concept"
source:
  - "README.md"
  - "docs/ticket-lifecycle.md"
  - "docker/claude-home/agents/ticket-spec-reviewer.md"
---

What the factory deliberately or currently does not do.

- **Verification is after the merge,** so it can't stop a bad one. See [[Verify After Merge]].
- **No fix-up loop.** Review comments and FAIL verdicts never go back to a builder. It would need a new stage that reruns the [[Ticket Builder]] on the existing branch. See [[Human Merge Gate]].
- **One review per PR.** Later pushes aren't reviewed unless you remove `factory-reviewed`. See [[Review Stage]].
- **Ticket comments are never input.** See [[Ticket Description as Spec]].
- **With `spec_review: off`, the builder judges vagueness.** The [[Spec Stage]] catches most unclear tickets, but not a clear criterion that asks for the wrong thing.
- **One ticket at a time.** See [[Strictly Sequential]].
- **The preflight covers only the start of a build.** A backend that fails later can still block a ticket. See [[Preflight]].
- **Open network egress for agents.** See [[Trust Boundary]].

> [!info] Seen in the code, not in the project's docs
> - `StateStore.endStage` in the [[State Store]] is called only by a test. The [[Poll Loop]] clears the running stage with `update` instead.
> - The [[Review Stage]] and [[Close Stage]] look up `factory/KEY`, so a [[Regression Tests]] PR on `factory/KEY-regression` is never reviewed or tracked by the factory.
> - The [[Ticket Spec Reviewer]] is told the verifier has no login, but the [[Ticket Verifier]] can now sign in with documented test users. It may reject criteria the verifier could check.
