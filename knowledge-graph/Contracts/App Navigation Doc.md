---
kind: contract
summary: "Per-repo notes on how to reach every screen, and which test users to use, for agents that see no code."
aliases:
  - "docs/app-navigation.md"
  - "navigation_doc"
tags:
  - "factory/contract"
source:
  - "plugins/factory/skills/onboard-repo/templates/app-navigation.md.tmpl"
---

Per-repo notes on how to reach every screen, and which test users to use, for agents that see no code.

The [[Onboard Repo Skill]] writes it in the target repo by crawling the running app: routes, persistent UI, how to open menus, a real example URL for each dynamic route, and seeded local test users. The [[Ticket Verifier]] and [[Evidence Capture]] get its text in their prompts, and may sign in only with the accounts under "Test users". Never list a real account there.

The factory reads it before any repo code runs, so a ticket's own changes count only after the merge. In a [[Bootstrap Stage|new-project build]] it comes from the PR branch with test accounts cut out.

Missing notes are a common cause of UNTESTABLE verdicts in the [[Verify Stage]]. Its path is set in the [[factory.yml Contract]].
