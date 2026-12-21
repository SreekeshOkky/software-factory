---
kind: concept
summary: "Skips every tracker write, code-host write and push, but still runs the agents."
aliases:
  - "DRY_RUN"
tags:
  - "factory/concept"
source:
  - "README.md"
  - "orchestrator/src/vendor.ts"
---

Skips every tracker write, code-host write and push, but still runs the agents.

Vendors get the flag through [[Vendor Environment]] and log each write instead of making it. Reads still happen, and the stages skip the push themselves.

> [!warning] It costs tokens and it loops
> The agents really run. Because no labels change, a long-running dry run rebuilds the same ticket every poll, so use it with `--once`.

```bash
DRY_RUN=true docker compose run --rm factory node /app/orchestrator/dist/index.js --once
```

See also [[Poll Loop]] and [[Environment Variables]].
