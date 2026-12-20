#!/usr/bin/env node
// Builds the Quartz input folder for one site variant from the content repo.
//
//   node scripts/prepare-content.mjs <source-dir> <target-dir> <internal|public>
//
// internal: all three layers (revelation, explanation, ontology)
// public:   without the ontology layer; links pointing to it are removed too
//
// In both variants the unit page shows its layers one after another on a single
// page, so the rhythm of the book is preserved. Source files are never modified.
//
// Strings in LAYERS[].label and SEE_ALSO are reader-facing and stay Hungarian.
import fs from "node:fs"
import path from "node:path"

const [src, dest, variant = "internal"] = process.argv.slice(2)
if (!src || !dest || !["internal", "public"].includes(variant)) {
  console.error("Usage: prepare-content.mjs <source-dir> <target-dir> <internal|public>")
  process.exit(2)
}

const LAYERS = [
  { suffix: "-1-megnyilatkozas", label: "Megnyilatkozás", footnotePrefix: "m", css: "revelation" },
  { suffix: "-2-magyarazat", label: "Magyarázat", footnotePrefix: "y", css: "explanation" },
  { suffix: "-3-tomor-ontologia", label: "Tömör ontológia", footnotePrefix: "o", css: "ontology" },
]
const ONTOLOGY_SUFFIX = "-3-tomor-ontologia"
const SEE_ALSO = "Külön oldalon"
// Section of the unit note that only lists the layer links; replaced by the inlined layers.
const LAYER_LIST_HEADING = "## A három réteg"
// Unit navigation line ("previous unit" / "next unit") that the inlined layers go above.
const UNIT_NAV = /\n(?:Előző|Következő) egység/

const isDropped = (rel) =>
  variant === "public" && rel.replace(/\.md$/, "").endsWith(ONTOLOGY_SUFFIX)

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

// Body of a layer note: everything after the H1 up to the footer (the last standalone `---`).
// Footnotes get a per-layer prefix so several layers can share one page without collisions.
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
  for (let i = lines.length - 1; i >= 0; i--)
    if (lines[i].trim() === "---") {
      cut = i
      break
    }
  let main = (cut >= 0 ? lines.slice(0, cut) : lines).join("\n").trim()
  // headings inside a layer move one level down
  main = main.replace(/^(#{1,5}) /gm, "#$1 ")
  const rename = (s) => s.replace(/\[\^([^\]]+)\]/g, `[^${prefix}$1]`)
  return rename(main) + (defs.length ? "\n\n" + defs.map(rename).join("\n") : "")
}

// Wraps Markdown in a div the site's CSS colours by layer (quartz/styles/custom.scss).
// Blank lines around the content keep it parsed as Markdown.
const wrapLayer = (css, md) => `<div class="layer layer-${css}">\n\n${md}\n\n</div>`

// On a layer's own page: wrap everything between the H1 and the footer (last standalone `---`).
function wrapLayerPage(text, css) {
  const { fm, body } = splitFrontmatter(text)
  const lines = body.split("\n")
  const h1 = lines.findIndex((l) => /^# /.test(l))
  let footer = -1
  for (let i = lines.length - 1; i > h1; i--)
    if (lines[i].trim() === "---") {
      footer = i
      break
    }
  if (h1 < 0 || footer < 0) return text
  const inner = lines.slice(h1 + 1, footer).join("\n").trim()
  return fm + [...lines.slice(0, h1 + 1), "", wrapLayer(css, inner), "", ...lines.slice(footer)].join("\n")
}

// Prev/next navigation lines, e.g. "Előző egység: [[a|A]] · Következő egység: [[b|B]]",
// become call-to-action cards (styled in quartz/styles/custom.scss). The whole card is clickable.
const NAV_LABELS = { "Előző egység": "prev", "Következő egység": "next", "Következő téma": "next", Következő: "next" }
const NAV_SEGMENT = /^(Előző egység|Következő egység|Következő téma|Következő):\s*\[\[([^\]|]+)\|([^\]]+)\]\]$/

function navCards(text) {
  return text
    .split("\n")
    .map((line) => {
      const segments = line.split(/\s+·\s+/).map((seg) => seg.trim().match(NAV_SEGMENT))
      if (!line.trim() || segments.some((m) => !m)) return line
      const cards = segments.map(([, label, target, title]) => {
        const dir = NAV_LABELS[label]
        const arrow = dir === "next" ? `${title} →` : `← ${title}`
        return `<div class="page-nav-card page-nav-${dir}">\n\n<span class="page-nav-label">${label}</span>\n\n[[${target}|${arrow}]]\n\n</div>`
      })
      return `<nav class="page-nav">\n\n${cards.join("\n\n")}\n\n</nav>`
    })
    .join("\n")
}

function stripDroppedLinks(text, dropped) {
  if (!dropped.size) return text
  const re = /\[\[([^\]|#]+)(#[^\]|]*)?(\|[^\]]*)?\]\]/g
  const out = []
  for (const line of text.split("\n")) {
    let removed = false
    const next = line.replace(re, (all, target) => {
      if (dropped.has(target.replace(/\.md$/, ""))) {
        removed = true
        return ""
      }
      return all
    })
    if (!removed) {
      out.push(line)
      continue
    }
    // tidy up what is left: empty list items and dangling separators
    const cleaned = next
      .replace(/\s*·\s*(·\s*)+/g, " · ")
      .replace(/(:\s*)·\s*/g, "$1")
      .replace(/\s*·\s*$/, "")
      .replace(/,\s*$/, "")
    if (/^\s*[-*]\s*[^\[]*:\s*$/.test(cleaned) || /^\s*[-*]\s*$/.test(cleaned)) continue
    out.push(cleaned)
  }
  return out.join("\n")
}

const files = walk(src)
const notes = new Set(files.filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, "")))
const dropped = new Set([...notes].filter((n) => isDropped(n + ".md")))

fs.rmSync(dest, { recursive: true, force: true })
let written = 0
for (const rel of files) {
  if (isDropped(rel)) continue
  const from = path.join(src, rel)
  const to = path.join(dest, rel)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  if (!rel.endsWith(".md")) {
    fs.copyFileSync(from, to)
    continue
  }

  let text = fs.readFileSync(from, "utf8")
  const id = rel.replace(/\.md$/, "")
  const { fm } = splitFrontmatter(text)

  // unit page: inline the layers one after another
  if (/\n\s*-\s*unit\s*\n/.test(fm)) {
    const parts = []
    for (const layer of LAYERS) {
      const layerId = id + layer.suffix
      if (!notes.has(layerId) || dropped.has(layerId)) continue
      const layerText = fs.readFileSync(path.join(src, layerId + ".md"), "utf8")
      parts.push(
        wrapLayer(
          layer.css,
          `## ${layer.label}\n\n${layerBody(layerText, layer.footnotePrefix)}\n\n` +
            `<small>${SEE_ALSO}: [[${layerId}|${layer.label}]]</small>`,
        ),
      )
    }
    if (parts.length) {
      const listStart = text.indexOf("\n" + LAYER_LIST_HEADING + "\n")
      if (listStart >= 0) {
        const after = text.slice(listStart + 1)
        const end = after.search(new RegExp(UNIT_NAV.source + "|\\n---\\n"))
        text = text.slice(0, listStart) + "\n" + (end >= 0 ? after.slice(end) : "")
      }
      const marker = text.search(UNIT_NAV)
      const block = "\n" + parts.join("\n\n") + "\n\n---\n"
      text = marker >= 0 ? text.slice(0, marker) + block + text.slice(marker) : text + block
    }
  }

  const ownLayer = LAYERS.find((l) => id.endsWith(l.suffix))
  if (ownLayer) text = wrapLayerPage(text, ownLayer.css)

  text = stripDroppedLinks(text, dropped)
  text = navCards(text)
  fs.writeFileSync(to, text)
  written++
}
console.log(`prepare-content: ${variant} variant, ${written} notes, ${dropped.size} dropped -> ${dest}`)
