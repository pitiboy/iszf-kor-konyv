// node --test scripts/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync, spawnSync } from "node:child_process"

const here = path.dirname(new URL(import.meta.url).pathname)

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-"))
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s) }
  w("t/index.md", `---\ntitle: "Téma"\ntags:\n  - topic\n---\n\n# Téma\n\n- [[t/e|Egység]]\n`)
  w("t/e.md", `---\ntitle: "Egység"\ntags:\n  - unit\n---\n\n# Egység\n\nTéma: [[t/index|Téma]]\n\n## A három réteg\n\n- Megnyilatkozás: [[t/e-1-megnyilatkozas|Megnyilatkozás]]\n- Magyarázat: [[t/e-2-magyarazat|Magyarázat]]\n- Tömör ontológia: [[t/e-3-tomor-ontologia|Tömör ontológia]]\n\nKövetkező egység: [[t/index|Téma]]\n`)
  const layer = (n, label, extra = "") => `---\ntitle: "Egység – ${label}"\n---\n\n# Egység – ${label}\n\n${label} szövege${extra}.\n\n---\nEgység: [[t/e|Egység]] · Másik réteg: [[t/e-1-megnyilatkozas|M]] · [[t/e-3-tomor-ontologia|Tömör ontológia]]\n`
  w("t/e-1-megnyilatkozas.md", layer(1, "Megnyilatkozás", "[^1]") + "\n[^1]: lábjegyzet\n")
  w("t/e-2-magyarazat.md", layer(2, "Magyarázat"))
  w("t/e-3-tomor-ontologia.md", layer(3, "Tömör ontológia", "[^1]") + "\n[^1]: másik lábjegyzet\n")
  return dir
}

test("public variant: no ontology layer and no links left pointing to it", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "public"])
  assert.ok(!fs.existsSync(path.join(out, "t/e-3-tomor-ontologia.md")))
  for (const f of ["t/e.md", "t/e-2-magyarazat.md"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(out, f), "utf8"), /tomor-ontologia/)
  }
  const unitPage = fs.readFileSync(path.join(out, "t/e.md"), "utf8")
  assert.match(unitPage, /## Megnyilatkozás[\s\S]*## Magyarázat/)
  assert.doesNotMatch(unitPage, /## Tömör ontológia/)
})

test("internal variant: all three layers on one page with non-colliding footnotes", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "internal"])
  const unitPage = fs.readFileSync(path.join(out, "t/e.md"), "utf8")
  assert.match(unitPage, /## Megnyilatkozás[\s\S]*## Magyarázat[\s\S]*## Tömör ontológia/)
  assert.match(unitPage, /\[\^m1\]: lábjegyzet/)
  assert.match(unitPage, /\[\^o1\]: másik lábjegyzet/)
})

test("check-content: exit 0 on valid content, 1 on a broken link", () => {
  const src = fixture()
  const ok = spawnSync("node", [path.join(here, "check-content.mjs"), src])
  assert.equal(ok.status, 0, ok.stderr.toString())
  fs.appendFileSync(path.join(src, "t/e.md"), "\n[[does-not-exist]]\n")
  const bad = spawnSync("node", [path.join(here, "check-content.mjs"), src])
  assert.equal(bad.status, 1)
})

test("layers are wrapped in coloured divs, on the unit page and on their own pages", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "internal"])
  const unitPage = fs.readFileSync(path.join(out, "t/e.md"), "utf8")
  for (const css of ["revelation", "explanation", "ontology"]) assert.match(unitPage, new RegExp(`<div class="layer layer-${css}">`))
  const own = fs.readFileSync(path.join(out, "t/e-2-magyarazat.md"), "utf8")
  assert.match(own, /<div class="layer layer-explanation">\n\nMagyarázat szövege\.\n\n<\/div>/)
})

test("prev/next lines become clickable navigation cards", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "internal"])
  const unitPage = fs.readFileSync(path.join(out, "t/e.md"), "utf8")
  assert.match(unitPage, /<nav class="page-nav">/)
  assert.match(unitPage, /<div class="page-nav-card page-nav-next">[\s\S]*\[\[t\/index\|Téma →\]\]/)
  assert.doesNotMatch(unitPage, /^Következő egység:/m)
})

test("topic page: numbered sections with their layers as anchor links, own-listing marker", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "internal"])
  const topic = fs.readFileSync(path.join(out, "t/index.md"), "utf8")
  assert.match(topic, /<div class="topic-units">\n\n## Egységek\n\n1\. \[\[t\/e\|Egység\]\]\n   - <span class="topic-layer layer-revelation">\[\[t\/e#Megnyilatkozás\|Megnyilatkozás\]\]<\/span>/)
  assert.match(topic, /layer-ontology">\[\[t\/e#Tömör ontológia/)
  assert.match(topic, /<span class="own-listing"><\/span>/)
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "public"])
  assert.doesNotMatch(fs.readFileSync(path.join(out, "t/index.md"), "utf8"), /ontológia/)
})

test("navigation labels: topics stay 'téma', units are 'fejezet'", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "internal"])
  const unitPage = fs.readFileSync(path.join(out, "t/e.md"), "utf8")
  assert.match(unitPage, /^Téma: \[\[t\/index/m)
  assert.match(unitPage, /page-nav-label">Következő fejezet:<\/span> \[\[t\/index/)
})

test("layer pages step through the sibling layers, the ends lead to the neighbouring chapters", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "internal"])
  const page = (f) => fs.readFileSync(path.join(out, f), "utf8")
  const mid = page("t/e-2-magyarazat.md")
  assert.match(mid, /Előző réteg:<\/span> \[\[t\/e-1-megnyilatkozas\|← Megnyilatkozás\]\]/)
  assert.match(mid, /Következő réteg:<\/span> \[\[t\/e-3-tomor-ontologia\|Tömör ontológia →\]\]/)
  const last = page("t/e-3-tomor-ontologia.md")
  assert.match(last, /Előző réteg:<\/span> \[\[t\/e-2-magyarazat/)
  assert.match(last, /Következő fejezet:<\/span> \[\[t\/index\|Téma →\]\]/)
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "public"])
  assert.match(page("t/e-2-magyarazat.md"), /Következő fejezet:<\/span> \[\[t\/index/)
  assert.doesNotMatch(page("t/e-2-magyarazat.md"), /Következő réteg/)
})

test("reading-progress.json: internal variant only, countable pages with topic, title and words", () => {
  const src = fixture(), out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "internal"])
  const data = JSON.parse(fs.readFileSync(path.join(out, "reading-progress.json"), "utf8"))
  assert.equal(data.v, 1)
  assert.deepEqual(Object.keys(data.pages).sort(), ["t/e", "t/e-1-megnyilatkozas", "t/e-2-magyarazat", "t/e-3-tomor-ontologia"])
  assert.equal(data.pages["t/e"].t, "t")
  assert.equal(data.pages["t/e"].n, "Egység")
  assert.ok(data.pages["t/e"].w > data.pages["t/e-2-magyarazat"].w)
  execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, "public"])
  assert.ok(!fs.existsSync(path.join(out, "reading-progress.json")))
})

test("glossary: every unit in Hungarian alphabetical order, no ontology link in public", () => {
  const src = fixture()
  const w = (rel, s) => { fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true }); fs.writeFileSync(path.join(src, rel), s) }
  for (const [file, title] of [["t/cs", "Csend"], ["t/az", "Az Árnyék"], ["t/c", "Cél"]]) {
    w(`${file}.md`, `---\ntitle: "${title}"\ntopic: "Téma"\ntags:\n  - unit\n---\n\n# ${title}\n`)
    w(`${file}-2-magyarazat.md`, `---\ntitle: "${title} – Magyarázat"\n---\n\n# ${title}\n\nSzöveg.\n\n---\nEgység: [[${file}|${title}]]\n`)
  }
  for (const variant of ["internal", "public"]) {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "iszf-out-"))
    execFileSync("node", [path.join(here, "prepare-content.mjs"), src, out, variant])
    const page = fs.readFileSync(path.join(out, "szoszedet.md"), "utf8")
    assert.deepEqual(page.match(/^## .+$/gm), ["## A", "## C", "## Cs", "## E"])
    assert.deepEqual([...page.matchAll(/^- \[\[[^|]+\|([^\]]+)\]\]/gm)].map((m) => m[1]), ["Az Árnyék", "Cél", "Csend", "Egység"])
    assert.match(page, /\[\[t\/index\|Téma\]\]/)
    if (variant === "public") assert.doesNotMatch(page, /Tömör ontológia/)
    else assert.match(page, /\[\[t\/e#Tömör ontológia\|Tömör ontológia\]\]/)
  }
})
