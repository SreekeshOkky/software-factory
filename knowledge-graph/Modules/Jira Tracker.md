---
kind: module
summary: "Jira Cloud client behind the Tracker interface."
aliases:
  - "trackers/jira"
  - "Jira"
  - "jqlFor"
tags:
  - "factory/module"
source:
  - "orchestrator/src/trackers/jira/index.ts"
depends_on:
  - "[[Factory Config Loader]]"
  - "[[Progress Labels]]"
  - "[[Logger]]"
  - "[[Tracker Interface]]"
  - "[[Jira Markup]]"
tested_by:
  - "[[Regression Fix Tests]]"
  - "[[Repo Contract Tests]]"
  - "[[Spec Review Tests]]"
  - "[[Jira Tracker Tests]]"
---

Jira Cloud client behind the Tracker interface.

- Builds the [[Work Queues]] as JQL in `jqlFor`.
- Routes by project, preferring a repo whose `component` matches.
- Uses the v2 API for issue text and comments, because it takes wiki markup instead of ADF JSON ([[Jira Markup]]).
- Makes up to 4 attempts on network errors, 429 and 5xx, with backoff. Other 4xx errors fail at once.
- Can give the [[Ticket Builder]] the Atlassian Rovo MCP server. It is off by default because it exposes the Jira credentials to the agent (see [[Trust Boundary]]).

Its credentials are in [[Environment Variables]].
