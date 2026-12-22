---
kind: concept
summary: "Per-repo recipes that say what the red tests must assert for each kind of ticket."
aliases:
  - "ticket_modes"
  - "Mode recipe"
tags:
  - "factory/concept"
source:
  - "orchestrator/src/repo.ts"
  - "plugins/factory/skills/onboard-repo/templates/factory.yml.tmpl"
---

Per-repo recipes that say what the red tests must assert for each kind of ticket.

A mode has a `match` (labels or issue types) and a `recipe`. The first non-default mode that matches wins; otherwise `default`, which every [[factory.yml Contract|factory.yml]] must define. For example, a `content` mode for blog posts asserts different things from a code change.

`selectMode` in the [[Repo Contract Loader]] picks the mode, [[Prompts]] passes the recipe to the [[Ticket Builder]], and the [[Red-Green Skill]] tells the builder to follow it. The [[Ticket Spec Reviewer]] is told the mode's name.
