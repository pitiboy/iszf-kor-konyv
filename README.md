# Az Igaz Szeretet Forrás KÖR Könyve – weboldal

Ez a repó a könyv weboldalának **kódja**: a Quartz-alapú oldal, a build-szkriptek, a CI és a szabályrendszer.
A könyv **szövege** a privát [`iszf-kor-konyv-tartalom`](https://github.com/pitiboy/iszf-kor-konyv-tartalom) repóban él.

## Két változat

| Változat | Rétegek | Hol |
|---|---|---|
| `kulso` | megnyilatkozás, magyarázat | nyilvános Cloudflare Pages projekt: `iszf-kor-konyv` |
| `belso` | megnyilatkozás, magyarázat, tömör ontológia | Cloudflare Pages projekt: `iszf-kor-konyv-belso`, Cloudflare Access mögött |

A külső változat csak akkor épül és élesedik, ha a `DEPLOY_PUBLIC` Actions-változó (Settings → Secrets and variables → Actions → **Variables**) értéke `true` vagy `1`. Üresen vagy más értékkel csak a belső épül. A változót abban a repóban kell beállítani, ahonnan a futás indul (szövegváltozásnál a tartalomrepóban).

Mindkét változatban az egység oldala egymás után, egy oldalon mutatja a rétegeket, hogy megmaradjon a könyv ritmusa. A rétegek külön oldala is megmarad a gráf és a hivatkozások miatt.

## Futtatás a saját gépen

Kell: Node.js 22.22 vagy újabb, npm 10.9.2 vagy újabb, és a két repó egymás mellett:

```
munka/
  iszf-kor-konyv/            ← ez a repó
  iszf-kor-konyv-tartalom/   ← a szöveg
```

```bash
npm ci
npm run dev          # belső változat, http://localhost:8080
npm run dev:kulso    # külső változat
npm run tartalom:ellenorzes
```

Ha a tartalom máshol van: `TARTALOM_DIR=/út/a/content npm run dev`.

A build előtt a szöveg a `/tmp/iszf-tartalom-<változat>` mappába kerül (a repón kívül, mert a Quartz kihagyja a `.gitignore`-ban lévő fájlokat). Szöveget soha ne a kódrepóban szerkessz.

## Szerkezet

- `quartz/`, `quartz.ts`, `quartz.config.yaml`: a Quartz v5 (MIT licenc) és a beállításai
- `scripts/prepare-content.mjs`: a tartalomrepóból elkészíti a `content/` mappát egy változathoz
- `scripts/check-content.mjs`: hivatkozások, frontmatter, lábjegyzetek, URL-ütközések ellenőrzése
- `.github/workflows/build-deploy.yml`: build és élesítés (a tartalomrepó is ezt hívja)
- `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.cursor/`: szabályok AI-ügynököknek

## Élesítés beállítása (egyszer)

1. **Deploy kulcs a tartalomhoz.** `ssh-keygen -t ed25519 -f tartalom_deploy -N ""`. A `tartalom_deploy.pub` megy a tartalomrepó *Settings → Deploy keys* részébe, írási jog **nélkül**. A `tartalom_deploy` privát fele ennek a repónak a `CONTENT_DEPLOY_KEY` titka lesz.
2. **Cloudflare.** API token *Account → Cloudflare Pages → Edit* joggal. A két Pages projektet (`iszf-kor-konyv`, `iszf-kor-konyv-belso`) az első élesítés magától létrehozza. Mindkét repóban titokként: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
3. **Cloudflare Access.** Zero Trust → Access → Applications: a `iszf-kor-konyv-belso.pages.dev` (és az előnézeti `*.iszf-kor-konyv-belso.pages.dev`) elé egy alkalmazás, belépés e-mail kóddal vagy Google-lal, a megengedett címek listájával.
4. A `quartz.config.yaml`-ban a `baseUrl` legyen a végleges cím.

Titok nélkül is lefut a build, csak az élesítés marad ki. A kész oldal ilyenkor artifactként letölthető az Actions oldalán.

## Feladatok

A tervet a [projekttábla](https://github.com/users/pitiboy/projects/5) és az issue-k milestone-jai követik (1. Alapok … 6. Saját gráf és AI).
