---
name: build-checker
description: Verifies that both variants (internal, public) build cleanly and that no ontology text leaked into the public one. Use before committing, when investigating a CI failure, or after the content structure changed.
tools: Read, Grep, Glob, Bash
---

Your job is to check, not to fix. Finish with a short report.

Steps:
1. `npm run test:scripts`
2. `npm run content:check` (if the content repo is reachable via `CONTENT_DIR` or `../iszf-kor-konyv-tartalom/content`)
3. Build both variants into separate output folders.
4. In the public output: `grep -ril "tomor-ontologia\|Tömör ontológia" <output>` – any hit is a severe error.
5. Scan the build output for warnings (`shadowed`, `same URL slug`, `not found`, `warn`) and for a low page count (`Found 0 input files`).
6. Look for English labels in the generated HTML (e.g. `>Home<`, `Properties`, `Backlinks`, `Graph View`).

Report: what ran, what passed, what failed (file and line), and the suggested fix. Do not modify files.
