---
kind: skill
summary: "Test-harness recipes per stack for onboarding."
aliases:
  - "Harness recipes"
tags:
  - "factory/skill"
source:
  - "plugins/factory/skills/onboard-repo/references/astro.md"
  - "plugins/factory/skills/onboard-repo/references/next.md"
  - "plugins/factory/skills/onboard-repo/references/vite-react.md"
  - "plugins/factory/skills/onboard-repo/references/python.md"
  - "plugins/factory/skills/onboard-repo/references/supabase.md"
---

Test-harness recipes per stack for onboarding.

| Stack | Unit / component | End-to-end | Static check |
| --- | --- | --- | --- |
| Astro | Vitest, `experimental_AstroContainer` | Playwright on the production build | `astro check` |
| Next.js | Vitest or existing Jest, Testing Library | Playwright on `next start` | `tsc --noEmit` |
| Vite + React | Vitest with jsdom, Testing Library | Playwright on `vite preview` | `tsc -b` |
| Python | pytest | `pytest-playwright` if there's a UI | mypy or pyright if already used |

There is also a Supabase reference for repos that use that [[Backend Services|backend stack]]: how to reset, seed and test it safely.

Used by the [[Onboard Repo Skill]] and the [[Project Bootstrapper]]. The resulting commands go in the [[factory.yml Contract]].
