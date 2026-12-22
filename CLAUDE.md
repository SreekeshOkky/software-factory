# Software factory

See [README.md](README.md) for what this is and how the code is laid out.

## Checks
Run in `orchestrator/` before finishing a code change: `npm test`, `npm run typecheck`.

## Keep the knowledge graph current
`knowledge-graph/` is an Obsidian vault that describes this repo. Update it in the same change as the code:

1. Find the notes whose frontmatter `source` lists a file you changed (`grep -rl "<path>" knowledge-graph`). Read each one, and edit its text and `summary` if they no longer match the code. Leave it alone if it's still right.
2. For a new file in `orchestrator/src` or `orchestrator/test`, add a note in `Modules/`, `Stages/` or `Tests/` with `kind`, `summary`, `tags` and `source` (that file first), and link to it from a related note. For a deleted or renamed file, fix or remove its note and the links to it.
3. Run `npm run graph:sync` in `orchestrator/`. Fix its errors and check every note it lists in a warning.

Don't edit `depends_on`, `tested_by` or `tests` by hand; the script writes them from the imports. Link notes with `[[wikilinks]]`, and write source paths as code, not links.
