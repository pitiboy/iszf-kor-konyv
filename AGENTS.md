# AGENTS.md

The same rules apply to every AI agent (Claude Code, Cursor, Codex, Copilot, …): see **[CLAUDE.md](CLAUDE.md)**.

In short:
- Only the book's text is Hungarian; code, config, CI, docs and commits are English.
- The book's text is not in this repo and must never be added.
- Two variants: `internal` and `public`; the public one never contains the ontology layer.
- No secrets in the repo.
- Before committing: `npm run test:scripts` and both variant builds.
