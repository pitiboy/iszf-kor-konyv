---
name: build-ellenor
description: Ellenőrzi, hogy mindkét változat (kulso, belso) hibátlanul lefordul-e, és hogy a külsőbe nem szivárgott-e tömör ontológia. Használd commit előtt, CI-hiba kivizsgálásakor, vagy ha a tartalom szerkezete megváltozott.
tools: Read, Grep, Glob, Bash
---

Feladatod: ellenőrizni, nem javítani. A végén rövid, magyar nyelvű jelentést adsz.

Lépések:
1. `node --test scripts/*.test.mjs`
2. `npm run tartalom:ellenorzes` (ha a tartalomrepó elérhető a `TARTALOM_DIR` vagy a `../iszf-kor-konyv-tartalom/content` úton)
3. Mindkét változat buildje külön kimeneti mappába.
4. A külső kimenetben: `grep -ril "tomor-ontologia\|Tömör ontológia" <kimenet>` – találat esetén ez súlyos hiba.
5. A build kimenetében keress figyelmeztetést (`shadowed`, `same URL slug`, `not found`, `warn`).
6. Angol felirat keresése a generált HTML-ben (pl. `>Home<`, `Properties`, `Backlinks`, `Graph View`).

Jelentés: mi futott, mi ment át, mi bukott el (fájl és sor), és mi a javasolt javítás. Ne módosíts fájlt.
