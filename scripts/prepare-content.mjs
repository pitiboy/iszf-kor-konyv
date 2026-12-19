#!/usr/bin/env node
// A tartalomrepó jegyzeteiből elkészíti a Quartz `content/` mappáját egy adott változathoz.
//
//   node scripts/prepare-content.mjs <forrás-mappa> <cél-mappa> <belso|kulso>
//
// belso: mindhárom réteg (megnyilatkozás, magyarázat, tömör ontológia)
// kulso: a tömör ontológia nélkül
//
// Mindkét változatban az egység oldala sorban, egy oldalon mutatja a rétegeket,
// hogy megmaradjon a könyv ritmusa. A forrásfájlok nem változnak.
import fs from "node:fs"
import path from "node:path"

const [src, dest, variant = "belso"] = process.argv.slice(2)
if (!src || !dest || !["belso", "kulso"].includes(variant)) {
  console.error("Használat: prepare-content.mjs <forrás> <cél> <belso|kulso>")
  process.exit(2)
}

const LAYERS = [
  { suffix: "-1-megnyilatkozas", label: "Megnyilatkozás", fn: "m" },
  { suffix: "-2-magyarazat", label: "Magyarázat", fn: "y" },
  { suffix: "-3-tomor-ontologia", label: "Tömör ontológia", fn: "o" },
]
const ONTO = "-3-tomor-ontologia"
const isDropped = (rel) => variant === "kulso" && rel.replace(/\.md$/, "").endsWith(ONTO)

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, base, out)
    else out.push(path.relative(base, p).split(path.sep).join("/"))
  }
  return out
}

function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/)
  return m ? { fm: m[0], body: text.slice(m[0].length) } : { fm: "", body: text }
}

// Egy réteg törzse: a H1 utáni szöveg a lábléc (utolsó önálló `---`) előttig,
// a lábjegyzetek egyedi előtaggal, hogy több réteg egy oldalon ne ütközzön.
function layerBody(text, prefix) {
  let { body } = splitFrontmatter(text)
  body = body.replace(/^\s*# .*\n/, "")
  const defs = []
  body = body.replace(/^\[\^([^\]]+)\]:.*$/gm, (line) => {
    defs.push(line)
    return ""
  })
  const lines = body.split("\n")
  let cut = -1
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].trim() === "---") { cut = i; break }
  let main = (cut >= 0 ? lines.slice(0, cut) : lines).join("\n").trim()
  // a rétegen belüli címek egy szinttel lejjebb kerülnek
  main = main.replace(/^(#{1,5}) /gm, "#$1 ")
  const rename = (s) => s.replace(/\[\^([^\]]+)\]/g, `[^${prefix}$1]`)
  return rename(main) + (defs.length ? "\n\n" + defs.map(rename).join("\n") : "")
}

function stripDroppedLinks(text, dropped) {
  if (!dropped.size) return text
  const re = /\[\[([^\]|#]+)(#[^\]|]*)?(\|[^\]]*)?\]\]/g
  const out = []
  for (const line of text.split("\n")) {
    let removed = false
    const nl = line.replace(re, (all, target) => {
      if (dropped.has(target.replace(/\.md$/, ""))) { removed = true; return "" }
      return all
    })
    if (!removed) { out.push(line); continue }
    // a megmaradt sor rendbetétele: üres listaelem vagy felsorolás-maradék
    const cleaned = nl.replace(/\s*·\s*(·\s*)+/g, " · ").replace(/(:\s*)·\s*/g, "$1").replace(/\s*·\s*$/, "").replace(/,\s*$/, "")
    if (/^\s*[-*]\s*[^\[]*:\s*$/.test(cleaned) || /^\s*[-*]\s*$/.test(cleaned)) continue
    out.push(cleaned)
  }
  return out.join("\n")
}

const files = walk(src)
const noteSet = new Set(files.filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, "")))
const dropped = new Set([...noteSet].filter((n) => isDropped(n + ".md")))

fs.rmSync(dest, { recursive: true, force: true })
let written = 0
for (const rel of files) {
  if (isDropped(rel)) continue
  const from = path.join(src, rel)
  const to = path.join(dest, rel)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  if (!rel.endsWith(".md")) { fs.copyFileSync(from, to); continue }

  let text = fs.readFileSync(from, "utf8")
  const id = rel.replace(/\.md$/, "")
  const { fm } = splitFrontmatter(text)

  // egységoldal: a rétegek egymás után
  if (/\n\s*-\s*egyseg\s*\n/.test(fm)) {
    const parts = []
    for (const L of LAYERS) {
      const layerId = id + L.suffix
      if (!noteSet.has(layerId) || dropped.has(layerId)) continue
      const lt = fs.readFileSync(path.join(src, layerId + ".md"), "utf8")
      parts.push(`## ${L.label}\n\n${layerBody(lt, L.fn)}\n\n<small>Külön oldalon: [[${layerId}|${L.label}]]</small>`)
    }
    if (parts.length) {
      text = text.replace(/\n## A három réteg\n[\s\S]*?(?=\n(?:Előző|Következő) egység|\n---\n|$)/, "\n")
      const marker = text.search(/\n(?:Előző|Következő) egység/)
      const block = "\n" + parts.join("\n\n") + "\n\n---\n"
      text = marker >= 0 ? text.slice(0, marker) + block + text.slice(marker) : text + block
    }
  }

  text = stripDroppedLinks(text, dropped)
  fs.writeFileSync(to, text)
  written++
}
console.log(`prepare-content: ${variant} változat, ${written} jegyzet, ${dropped.size} kihagyva → ${dest}`)
