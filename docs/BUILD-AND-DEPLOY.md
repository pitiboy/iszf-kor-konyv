# Build and deploy flow

How the website gets built from two repositories and deployed to Cloudflare Pages.

## Repositories

| Repo | Visibility | Holds |
|---|---|---|
| `pitiboy/iszf-kor-konyv` (code) | public | Quartz, `scripts/`, the **reusable** workflow `.github/workflows/build-deploy.yml` |
| `pitiboy/iszf-kor-konyv-tartalom` (content) | private | the book's Markdown notes in `content/`, a thin workflow `.github/workflows/validate-and-deploy.yml` |

There is exactly **one** build-and-deploy implementation: `build-deploy.yml` in the code repo. The content repo does not copy it; it calls it.

## Who triggers what

```mermaid
flowchart LR
  subgraph content["iszf-kor-konyv-tartalom (private)"]
    CPush["push to main / Run workflow"] --> CWF["validate-and-deploy.yml"]
    CWF --> Validate["job: validate<br/>check-content.mjs"]
    Validate --> Call["job: build-and-deploy<br/>uses: iszf-kor-konyv/…/build-deploy.yml@main"]
  end

  subgraph code["iszf-kor-konyv (public)"]
    KPush["push to main / PR / Run workflow"] --> BD["build-deploy.yml<br/>(reusable workflow)"]
  end

  Call -- "workflow_call<br/>secrets: inherit" --> BD

  BD --> CF["Cloudflare Pages"]
  CF --> Internal["iszf-kor-konyv-belso.pages.dev<br/>(internal, behind Access)"]
  CF -. "only if DEPLOY_PUBLIC = true/1" .-> Public["iszf-kor-konyv.pages.dev<br/>(public)"]
```

- **Text changes** (push to `main` in the content repo, or *Run workflow* there) → the content repo's workflow validates the text, then calls the code repo's `build-deploy.yml`. This is the path that deploys today.
- **Code changes** (push to `main` in the code repo) → `build-deploy.yml` runs directly in the code repo. It can only build and deploy if it can read the private content, which needs the `CONTENT_DEPLOY_KEY` secret (see below). Without it, the content steps and the deploy are skipped, and a code change becomes visible only at the next content-repo run.

## How each side reads the other

```mermaid
sequenceDiagram
  participant CR as content repo workflow
  participant BD as build-deploy.yml (runs in the caller's context)
  participant Code as code repo (public)
  participant Content as content repo (private)
  participant CF as Cloudflare Pages

  CR->>BD: workflow_call (secrets: inherit)
  BD->>Code: checkout (public, no credentials needed)
  alt called from the content repo
    BD->>Content: checkout with the run's own GITHUB_TOKEN
  else started in the code repo
    BD->>Content: checkout with CONTENT_DEPLOY_KEY (read-only SSH deploy key)
  end
  BD->>BD: check-content → prepare-content (variant) → quartz build
  BD->>CF: wrangler pages deploy (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
```

- A reusable workflow runs **in the context of the caller**. Called from the content repo, `github.repository` is the content repo, so its own token can check out the private text; the public code repo needs no credentials.
- Started in the code repo, the run has no access to the private content repo, so it uses a read-only **deploy key**: the public half is on the content repo (*Settings → Deploy keys*), the private half is the code repo's `CONTENT_DEPLOY_KEY` secret.

## Inside `build-deploy.yml`

```mermaid
flowchart TD
  V["job: variants<br/>reads vars.DEPLOY_PUBLIC"] -->|"['internal'] or ['internal','public']"| B
  subgraph B["job: build (matrix per variant)"]
    B1["checkout code + content"] --> B2["npm ci"]
    B2 --> B3["check-content.mjs<br/>links, frontmatter, footnotes"]
    B3 --> B4["prepare-content.mjs &lt;variant&gt;<br/>→ $RUNNER_TEMP/content-&lt;variant&gt;"]
    B4 --> B5["quartz build -d … -o public<br/>fails if &lt; 50 pages"]
    B5 --> B6["upload artifact site-&lt;variant&gt;"]
  end
  B --> D
  subgraph D["job: deploy (matrix, skipped on PRs)"]
    D1["download artifact"] --> D2["wrangler pages project create (first run only)"]
    D2 --> D3["wrangler pages deploy"]
  end
```

- `prepare-content.mjs` writes **outside** the repo because Quartz skips `.gitignore`'d paths; building from `content/` would produce an empty site.
- `internal` keeps all three layers; `public` drops the ontology layer and every link to it.
- Pull requests build but never deploy.

## Configuration

| Name | Kind | Where | Purpose |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | secret | both repos | Cloudflare Pages: Edit |
| `CLOUDFLARE_ACCOUNT_ID` | secret | both repos | Cloudflare account |
| `CONTENT_DEPLOY_KEY` | secret | code repo only | lets code-repo runs read the private content |
| `DEPLOY_PUBLIC` | variable | the repo the run starts from | `true`/`1` also builds and deploys the public variant |

Secrets are passed to the reusable workflow with `secrets: inherit`; variables (`vars.*`) come from the caller repo.

## Cloudflare

- Pages projects: `iszf-kor-konyv-belso` (internal) and `iszf-kor-konyv` (public). Created by the first deploy. Don't rename them: the Access application is bound to `iszf-kor-konyv-belso.pages.dev` and `*.iszf-kor-konyv-belso.pages.dev`.
- Pushes to `main` deploy to production; other branches get a preview URL (`<branch>.<project>.pages.dev`).
