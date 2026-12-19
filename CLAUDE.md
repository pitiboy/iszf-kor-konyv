# CLAUDE.md – iszf-kor-konyv (kód)

Ez a repó a könyv weboldalának kódja. A szöveg **nem itt** van, hanem a privát `pitiboy/iszf-kor-konyv-tartalom` repóban. Olvasd el a README-t is.

## Nyelv

- A felhasználó magyar. Issue, commit, megjegyzés, dokumentáció és felületi szöveg magyarul.
- Kódban az azonosítók lehetnek angolok, ha a Quartz konvenciója az; a projektre jellemző fogalmak (réteg, egység, téma, változat) magyarul maradnak, ahogy a meglévő kód is használja.

## Alapszabályok

1. **A könyv szövegéhez itt nem nyúlsz.** A `content/` generált mappa. Ha szövegbeli hibát látsz, issue-t nyitsz `tartalom` címkével, vagy a tartalomrepóban dolgozol annak szabályai szerint.
2. **Szöveg nem kerülhet ebbe a repóba.** Ez a repó nyilvános lehet; a belső változat szövege (tömör ontológia) nem szivároghat ki tesztadatba, példába, képernyőképbe, issue-ba sem. Tesztekhez kitalált, rövid mintaszöveget használj (lásd `scripts/content.test.mjs`).
3. **Titok soha nem kerül a repóba.** Tokenek, kulcsok csak GitHub Actions titokként.
4. **A Quartz magját (`quartz/`) csak indokolt esetben módosítsd.** Előbb a `quartz.config.yaml`, egy plugin opciója vagy egy saját szkript legyen a megoldás. Ha mégis a magot kell módosítani, írd le a commitban, miért, hogy egy későbbi Quartz-frissítésnél látsszon.
5. **Két változat van: `kulso` és `belso`.** Minden változtatásnál gondold végig mindkettőt. A külsőbe soha nem kerülhet tömör ontológia, és nem maradhat rá mutató hivatkozás.

## Munkamenet

- Kezdeti időszak: közvetlenül a `main` ágra dolgozunk, PR nélkül, amíg a tulajdonos másként nem rendelkezik. Kicsi, egy célú commitok.
- Minden commit hivatkozzon az issue-ra (`#12`), és ha lezárja, `Closes #12`.
- Commit előtt:
  ```bash
  node --test scripts/*.test.mjs
  npm run tartalom:ellenorzes        # ha a tartalomrepó mellette van
  npm run tartalom:belso && npx quartz build -d /tmp/iszf-tartalom-belso -o /tmp/public-belso
  npm run tartalom:kulso && npx quartz build -d /tmp/iszf-tartalom-kulso -o /tmp/public-kulso
  ```
- A tartalom mindig a repón **kívüli** mappába kerül (`/tmp/iszf-tartalom-*`), mert a Quartz kihagyja a `.gitignore`-ban szereplő fájlokat; a `content/` mappából 0 oldal épülne.
- A build figyelmeztetéseit (pl. „Multiple source files produced the same URL slug”) hibának tekintsd.

## Feladatkezelés

- Issue-k és milestone-ok ebben a repóban vannak, a tartalmi feladatok is (`tartalom` címkével).
- Címkék: `tartalom`, `infra`, `szerkesztő`, `gráf`, `döntés`. A `döntés` címkés issue-ban nem döntesz helyette: összeszeded az opciókat, javasolsz, és vársz.
- A projekttábla az issue-k állapotát követi; lezárt issue magától a Done oszlopba kerül.

## Hasznos tudnivalók

- Quartz v5, Node 22.22+. Pluginok: `quartz.config.yaml`, `npm run install-plugins`.
- Locale: `hu-HU`. Angol felirat a felületen hibának számít.
- Hivatkozások: Obsidian-stílusú `[[mappa/fajl|Felirat]]`, teljes úttal.
- Fájlnév-konvenció a tartalomban: `NN-tema/NN-egyseg.md`, rétegek: `-1-megnyilatkozas`, `-2-magyarazat`, `-3-tomor-ontologia`. Egy mappán belül a `mappa/mappa.md` név tilos (ütközik az `index.md`-vel).

## Ügynökök

A `.claude/agents/` mappában: `quartz-fejleszto`, `build-ellenor`, `biztonsagi-or`. Parancsok: `.claude/commands/`.
