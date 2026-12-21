# Az Igaz Szeretet Forrás KÖR Könyve – website

This repo is the **code** of the book's website: the Quartz site, build scripts, CI and the rules for contributors and AI agents.
The book's **text** lives in the private [`iszf-kor-konyv-tartalom`](https://github.com/pitiboy/iszf-kor-konyv-tartalom) repo.

## Language

Only the book's text (and the reader-facing site labels) is Hungarian. Everything else – code, config, CI, docs, commits – is English.

## Variants

| Variant | Layers | Where |
|---|---|---|
| `internal` | revelation, explanation, ontology | Cloudflare Pages project `iszf-kor-konyv-belso`, behind Cloudflare Access. Always built. |
| `public` | revelation, explanation | Cloudflare Pages project `iszf-kor-konyv`, no login. Built only when `DEPLOY_PUBLIC` is on. |

`DEPLOY_PUBLIC` is an Actions **variable** (Settings → Secrets and variables → Actions → Variables). `true` or `1` (case-insensitive) builds and deploys the public variant; empty or anything else skips it. Set it in the repo the run starts from – for text changes that is the content repo.

In both variants a unit page shows its layers one after another, so the rhythm of the book is kept. Each layer also keeps its own page for the graph and backlinks.

## Running locally

Requires Node.js 22.22+ and npm 10.9.2+, with both repos side by side:

```
work/
  iszf-kor-konyv/            ← this repo
  iszf-kor-konyv-tartalom/   ← the text
```

```bash
npm ci
npm run dev            # internal variant, http://localhost:8080
npm run dev:public     # public variant
npm run content:check  # validate links, frontmatter, footnotes
npm run test:scripts
```

If the content is elsewhere: `CONTENT_DIR=/path/to/content npm run dev`.

The prepared content goes to `/tmp/iszf-content-<variant>`, outside the repo, because Quartz skips files listed in `.gitignore`. Never edit the text in this repo.

## Layout

- `quartz/`, `quartz.ts`, `quartz.config.yaml`: Quartz v5 (MIT) and its configuration
- `scripts/prepare-content.mjs`: builds the Quartz input for one variant from the content repo
- `scripts/check-content.mjs`: validates links, frontmatter, footnotes and URL collisions
- `.github/workflows/build-deploy.yml`: build and deploy (the content repo calls it too) – see [docs/BUILD-AND-DEPLOY.md](docs/BUILD-AND-DEPLOY.md)
- `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.cursor/`: rules for AI agents

## Deployment setup (once)

1. **Content deploy key** (only for builds started from this repo). `ssh-keygen -t ed25519 -f content_deploy -N ""`. Add `content_deploy.pub` to the content repo under *Settings → Deploy keys*, **without** write access. Store the private `content_deploy` as this repo's `CONTENT_DEPLOY_KEY` secret.
2. **Cloudflare.** An API token with *Account → Cloudflare Pages → Edit*. Store `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets in both repos. The first deploy creates the Pages projects.
3. **Cloudflare Access.** Zero Trust → Access → Applications → Self-hosted, public hostnames (custom input) `iszf-kor-konyv-belso.pages.dev` and `*.iszf-kor-konyv-belso.pages.dev`, an Allow policy listing the permitted emails, login with One-time PIN. The Pages project must exist first.

Without the secrets the build still runs and the deploy is skipped; the site is then downloadable as a workflow artifact.

### Preview deploy

*Actions → Preview deploy → Run workflow* builds any code ref and any content ref (branch, tag or full SHA) for one variant and deploys it as a Cloudflare Pages **preview**, never to production. The URL (`https://preview-<name>.<project>.pages.dev`) is in the run summary. Internal previews stay behind Cloudflare Access through the `*.iszf-kor-konyv-belso.pages.dev` hostname.

## Tasks

Tracked on the [project board](https://github.com/users/pitiboy/projects/5) and in the issues' milestones.
