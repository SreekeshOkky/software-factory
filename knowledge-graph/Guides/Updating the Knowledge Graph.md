---
kind: guide
summary: "How these notes stay in step with the code."
aliases:
  - "graph:sync"
  - "graph:check"
tags:
  - "factory/guide"
source:
  - "orchestrator/scripts/graph-sync.mjs"
  - ".github/workflows/knowledge-graph.yml"
  - "CLAUDE.md"
---

How these notes stay in step with the code.

Notes change in the same PR as the code they describe. A note's `source` property lists the files it covers.

1. Edit the notes whose `source` includes a file you changed.
2. Add a note for each new source or test file, with that file first in `source`.
3. Run the sync:

```bash
cd orchestrator && npm run graph:sync
```

`depends_on`, `tested_by` and `tests` are generated from the imports, so don't edit them by hand.

| Found on a PR | Result |
| --- | --- |
| Broken link, or a canvas card for a missing note | Fails |
| `source` path that doesn't exist | Fails |
| Source or test file without a note | Fails |
| Generated properties out of date | Fails |
| Source changed, but the note's text didn't | Warns |

> [!note] What it can't check
> Nothing proves that the text is right. A warning only says which notes to read again.

`CLAUDE.md` gives Claude Code the same steps. The hook that keeps changes going through PRs is the [[Pre-Push Hook]].
