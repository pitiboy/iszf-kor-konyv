# CLAUDE.md – iszf-kor-konyv (code)

This repo is the code of the book's website. The text is **not** here; it lives in the private `pitiboy/iszf-kor-konyv-tartalom` repo. Read the README too.

## Language

- **Only the book's text is Hungarian** (plus the reader-facing site labels in `quartz.config.yaml` and the display strings in `scripts/prepare-content.mjs`, which are part of how the text is presented).
- Everything else is English: code, identifiers, config keys, comments, CI workflows, docs, commit messages, issues.
- Talk to the owner in Hungarian.

## Ground rules

1. **Never touch the book's text here.** If you spot a text error, open an issue with the `content` label or work in the content repo under its rules.
2. **No text may enter this repo.** It may be public; the internal variant's text (the ontology layer) must not leak into test data, examples, screenshots or issues. Tests use short, made-up sample text (see `scripts/content.test.mjs`).
3. **No secrets in the repo.** Tokens and keys only as GitHub Actions secrets.
4. **Change the Quartz core (`quartz/`) only when justified.** Prefer `quartz.config.yaml`, a plugin option, or a script in `scripts/`. If you must change the core, explain why in the commit so a later Quartz upgrade can account for it.
5. **There are two variants: `internal` and `public`.** Consider both for every change. The public variant must never contain the ontology layer or links to it.

## Workflow

- For now we commit straight to `main`, no PRs, until the owner says otherwise. Small, single-purpose commits.
- Reference the issue in every commit (`#12`); use `Closes #12` when it finishes it.
- Before committing:
  ```bash
  npm run test:scripts
  npm run content:check              # if the content repo is next to this one
  npm run content:internal && npx quartz build -d /tmp/iszf-content-internal -o /tmp/public-internal
  npm run content:public && npx quartz build -d /tmp/iszf-content-public -o /tmp/public-public
  ```
- Prepared content always goes to a folder **outside** the repo (`/tmp/iszf-content-*`): Quartz skips `.gitignore`'d files, so building from `content/` yields 0 pages.
- Treat build warnings (e.g. "Multiple source files produced the same URL slug") as errors.

## Issues

- Issues and milestones live in this repo, content tasks included (`content` label).
- Labels: `content`, `infra`, `editor`, `graph`, `decision`. On a `decision` issue you don't decide: collect the options, recommend one, and wait for the owner.
- The project board follows issue state; closed issues move to Done automatically.

## Good to know

- Quartz v5, Node 22.22+. Plugins: `quartz.config.yaml`, `npm run install-plugins`.
- Site locale is `hu-HU`; an English label in the reader-facing UI is a bug.
- Links are Obsidian-style with full paths: `[[folder/file|Label]]`.
- Content file names: `NN-topic/NN-unit.md`; layers: `-1-megnyilatkozas` (revelation), `-2-magyarazat` (explanation), `-3-tomor-ontologia` (ontology). `folder/folder.md` is forbidden (collides with `index.md`).
- Frontmatter keys: `title`, `unit`, `topic`, `layer` (`revelation|explanation|ontology`), `order`, `tags` (`topic|unit|revelation|explanation|ontology|intro|source|closing`); sources also `type`, `status`.
- Theme: light "Pergamen", dark "Éjféli Forrás" (the default). Colours and fonts in `quartz.config.yaml`, styles in `quartz/styles/custom.scss`, logo and decoration SVGs in `quartz/static/`. `scripts/default-dark-theme.mjs` runs after `quartz build` in CI to make dark the default; local `--serve` builds skip it.
- `DEPLOY_PUBLIC` (Actions variable, `true`/`1`) turns on the public variant's build and deploy.

## Agents

`.claude/agents/`: `quartz-developer`, `build-checker`, `security-reviewer`. Commands in `.claude/commands/`: `/check`, `/work-issue`.
