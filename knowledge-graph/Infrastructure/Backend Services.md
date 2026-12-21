---
kind: infrastructure
summary: "Optional compose stacks for target repos that need a real backend."
aliases:
  - "services"
  - "Supabase"
  - "COMPOSE_FILE"
tags:
  - "factory/infrastructure"
source:
  - "services/README.md"
  - "services/supabase.yml"
---

Optional compose stacks for target repos that need a real backend.

Supabase is the only stack today: Postgres, Auth, REST, Storage and a mail sink. It has no Realtime, Edge Functions or image transformation. Turn it on with `COMPOSE_FILE` in `.env` ([[Environment Variables]]).

- The repo resets and seeds the data from its own `test` and `start` commands ([[factory.yml Contract]]).
- Each stack is one shared instance, which is safe because of [[Strictly Sequential]].
- No ports are published and secrets are fixed test values. Agents can reach the stack and know them, so never put real data in it ([[Trust Boundary]]).

SQLite, or a service the repo can start itself, needs nothing here. The [[Onboard Repo Skill]] works out which option fits. An unreachable backend shows up in the [[Preflight]].
