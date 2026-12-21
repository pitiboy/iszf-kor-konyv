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
// Internal variant only: also writes reading-progress.json, the list of countable pages (slug,
// topic folder, title, word count) that the reading-progress script needs (#40). The public
// variant gets no such file, which switches the feature off there.
//
// Both variants also get a generated glossary page (GLOSSARY_FILE): every unit (the concepts the
// book explains) in Hungarian alphabetical order, grouped by initial, with its topic and layers.
// As a root-level note it is listed at the bottom of the explorer ("Tartalom"), below the topics.
//
// Strings in LAYERS[].label, SEE_ALSO, RELABEL, UNITS_HEADING and GLOSSARY are reader-facing and
// stay Hungarian.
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

// Topics keep the name "téma"; a unit is a "fejezet" (chapter) of its topic. Only the displayed
// navigation labels change, the content repo keeps its own words.
const RELABEL = {
  "Előző egység": "Előző fejezet",
  "Következő egység": "Következő fejezet",
  Egység: "Fejezet",
}
const RELABEL_RE = new RegExp(`(^|·\\s*)(${Object.keys(RELABEL).join("|")}):(?=\\s*\\[\\[)`, "gm")
const relabel = (text) => text.replace(RELABEL_RE, (_, pre, label) => `${pre}${RELABEL[label]}:`)
// Topic page: the flat unit list becomes a numbered list of units, each with its layers.
const UNITS_HEADING = "## Egységek"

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
// Runs after relabel(), so it sees the site's labels.
const NAV_LABELS = {
  "Előző téma": "prev",
  "Előző fejezet": "prev",
  "Előző réteg": "prev",
  "Következő réteg": "next",
  "Következő téma": "next",
  "Következő fejezet": "next",
  Következő: "next",
}
const NAV_SEGMENT = /^(Előző téma|Előző fejezet|Előző réteg|Következő téma|Következő fejezet|Következő réteg|Következő):\s*\[\[([^\]|]+)\|([^\]]+)\]\]$/

function navCards(text) {
  return text
    .split("\n")
    .map((line) => {
      const segments = line.split(/\s+·\s+/).map((seg) => seg.trim().match(NAV_SEGMENT))
      if (!line.trim() || segments.some((m) => !m)) return line
      const cards = segments.map(([, label, target, title]) => {
        const dir = NAV_LABELS[label]
        const arrow = dir === "next" ? `${title} →` : `← ${title}`
        return `<div class="page-nav-card page-nav-${dir}">\n\n<span class="page-nav-label">${label}:</span> [[${target}|${arrow}]]\n\n</div>`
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

// Replaces the topic's unit list ("- [[unit|Title]]" lines, with an optional "## Egységek"
// heading above) with a numbered list of sections; under each, its layers as anchor links into
// the unit page, which shows all layers in order. The site CSS hides the folder page's own
// date-sorted listing when this block is present.
function topicUnits(text, isUnit, layersOf) {
  const lines = text.split("\n")
  const item = /^\s*[-*]\s*\[\[([^\]|#]+)\|([^\]]+)\]\]\s*$/
  const unitAt = (i) => {
    const m = lines[i]?.match(item)
    return m && isUnit(m[1]) ? m : null
  }
  const first = lines.findIndex((_, i) => unitAt(i))
  if (first < 0) return text
  let last = first
  while (unitAt(last + 1)) last++
  let start = first
  let k = first - 1
  while (k >= 0 && !lines[k].trim()) k--
  if (k >= 0 && lines[k].trim() === UNITS_HEADING) start = k
  const items = []
  for (let i = first; i <= last; i++) {
    const [, target, title] = unitAt(i)
    items.push(`${i - first + 1}. [[${target}|${title}]]`)
    for (const l of layersOf(target))
      items.push(`   - <span class="topic-layer layer-${l.css}">[[${target}#${l.label}|${l.label}]]</span>`)
  }
  const block = `<div class="topic-units">\n\n${UNITS_HEADING}\n\n${items.join("\n")}\n\n</div>`
  return [...lines.slice(0, start), block, ...lines.slice(last + 1)].join("\n")
}

// Glossary page, generated in both variants.
const GLOSSARY_FILE = "szoszedet.md"
const GLOSSARY = {
  title: "Szószedet",
  intro: "A könyvben magyarázott fogalmak betűrendben. Mindegyik a saját fejezetéhez vezet; alatta a téma és a rétegek.",
}
// Hungarian initials: accented vowels share a group with their base letter (except ö/ő and ü/ű,
// which are letters of their own), and the double letters are initials of their own.
const HU_DIGRAPHS = ["dzs", "cs", "dz", "gy", "ly", "ny", "sz", "ty", "zs"]
const HU_BASE = { á: "a", é: "e", í: "i", ó: "o", ő: "ö", ú: "u", ű: "ü" }
const collator = new Intl.Collator("hu", { sensitivity: "base" })
// Sort and group by the first meaningful word: a leading article ("A", "Az") is skipped.
const glossaryKey = (title) => title.replace(/^(?:az?)\s+/i, "").replace(/^[^\p{L}\p{N}]+/u, "")
function huInitial(word) {
  const w = word.toLowerCase()
  const d = HU_DIGRAPHS.find((g) => w.startsWith(g))
  const s = d ?? (HU_BASE[w[0]] ?? w[0])
  return s[0].toUpperCase() + s.slice(1)
}

function glossaryPage(units) {
  const sorted = [...units].sort((a, b) => collator.compare(glossaryKey(a.title), glossaryKey(b.title)))
  const groups = new Map()
  for (const u of sorted) {
    const letter = huInitial(glossaryKey(u.title))
    if (!groups.has(letter)) groups.set(letter, [])
    groups.get(letter).push(u)
  }
  const out = [`---\ntitle: "${GLOSSARY.title}"\n---`, "", GLOSSARY.intro, ""]
  out.push(
    `<nav class="glossary-letters">${[...groups.keys()]
      .map((l) => `<a href="#${l.toLowerCase()}">${l}</a>`)
      .join(" ")}</nav>`,
    "",
    `<div class="glossary">`,
    "",
  )
  for (const [letter, list] of groups) {
    out.push(`## ${letter}`, "")
    for (const u of list) {
      out.push(`- [[${u.id}|${u.title}]]`)
      const topic = u.topic && u.topicId ? `[[${u.topicId}|${u.topic}]]` : u.topic
      const layers = u.layers.map(
        (l) => `<span class="topic-layer layer-${l.css}">[[${u.id}#${l.label}|${l.label}]]</span>`,
      )
      out.push(`  <span class="glossary-meta">${[topic, ...layers].filter(Boolean).join(" ")}</span>`)
    }
    out.push("")
  }
  out.push("</div>", "")
  return out.join("\n")
}

// Folder indexes that list their own pages: the folder page's automatic listing is hidden.
const OWN_LISTING = `<span class="own-listing"></span>`

const files = walk(src)
// Topic pages only link forward ("Következő téma"); derive the previous topic from that.
const prevTopic = {}
for (const rel of files) {
  if (!rel.endsWith("/index.md")) continue
  const m = fs.readFileSync(path.join(src, rel), "utf8").match(/^Következő téma:\s*\[\[([^\]|#]+)\|/m)
  if (m) prevTopic[m[1]] = rel.replace(/\.md$/, "")
}
const notes = new Set(files.filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, "")))
const dropped = new Set([...notes].filter((n) => isDropped(n + ".md")))

// Folder indexes, the home page and the sources are not "read" pages.
const isCountable = (id) => id !== "index" && !id.endsWith("/index") && !id.startsWith("99-forrasok/")
const wordCount = (md) =>
  (md
    .replace(/^---\n[\s\S]*?\n---\n?/, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .match(/[\p{L}\p{N}]+/gu) ?? []).length
const progressPages = {}
const glossaryUnits = []
if (files.includes(GLOSSARY_FILE)) {
  console.error(`prepare-content: ${GLOSSARY_FILE} is generated; the content must not have one`)
  process.exit(1)
}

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

  const layersOf = (unit) => LAYERS.filter((l) => notes.has(unit + l.suffix) && !dropped.has(unit + l.suffix))
  if (/\n\s*-\s*unit\s*\n/.test(fm) && layersOf(id).length) {
    const field = (k) => fm.match(new RegExp(`^${k}:\\s*"?(.*?)"?\\s*$`, "m"))?.[1]
    const topicId = id.split("/")[0] + "/index"
    glossaryUnits.push({
      id,
      title: field("title") ?? id.split("/").pop(),
      topic: field("topic") ?? "",
      topicId: notes.has(topicId) ? topicId : null,
      layers: layersOf(id),
    })
  }
  if (/\n\s*-\s*topic\s*\n/.test(fm))
    text = topicUnits(text, (t) => notes.has(t) && layersOf(t).length > 0, layersOf)
  if (prevTopic[id] && notes.has(prevTopic[id])) {
    const title = fs.readFileSync(path.join(src, prevTopic[id] + ".md"), "utf8").match(/^title:\s*"?(.*?)"?\s*$/m)?.[1]
    if (title) text = text.replace(/^(Következő téma:)/m, `Előző téma: [[${prevTopic[id]}|${title}]] · $1`)
  }
  if (id.endsWith("/index") && /\[\[/.test(text)) text = text.trimEnd() + "\n\n" + OWN_LISTING + "\n"

  const ownLayer = LAYERS.find((l) => id.endsWith(l.suffix))
  if (ownLayer) {
    text = wrapLayerPage(text, ownLayer.css)
    // Layer pages step through the layers of their chapter. At the ends the button leads to
    // the previous/next chapter (taken from the unit note), so the reading order is unbroken.
    const unitId = id.slice(0, -ownLayer.suffix.length)
    const siblings = layersOf(unitId)
    const at = siblings.findIndex((l) => l.suffix === ownLayer.suffix)
    const unitFile = path.join(src, unitId + ".md")
    const unitNav = fs.existsSync(unitFile) ? fs.readFileSync(unitFile, "utf8") : ""
    const chapter = (label) => unitNav.match(new RegExp(`^(?:.*·\\s*)?${label} egység:\\s*(\\[\\[[^\\]]+\\]\\])`, "m"))?.[1]
    const layerLink = (l) => `[[${unitId + l.suffix}|${l.label}]]`
    const segments = []
    if (at > 0) segments.push(`Előző réteg: ${layerLink(siblings[at - 1])}`)
    else if (chapter("Előző")) segments.push(`Előző egység: ${chapter("Előző")}`)
    if (at >= 0 && at < siblings.length - 1) segments.push(`Következő réteg: ${layerLink(siblings[at + 1])}`)
    else if (chapter("Következő")) segments.push(`Következő egység: ${chapter("Következő")}`)
    if (segments.length) text = text.trimEnd() + "\n\n" + segments.join(" · ") + "\n"
  }

  text = stripDroppedLinks(text, dropped)
  text = navCards(relabel(text))
  if (variant === "internal" && isCountable(id)) {
    const title = fm.match(/^title:\s*"?(.*?)"?\s*$/m)?.[1] ?? id.split("/").pop()
    progressPages[id] = { t: id.split("/")[0], n: title, w: wordCount(text) }
  }
  fs.writeFileSync(to, text)
  written++
}
if (glossaryUnits.length) {
  fs.writeFileSync(path.join(dest, GLOSSARY_FILE), glossaryPage(glossaryUnits))
  written++
}
if (variant === "internal")
  fs.writeFileSync(path.join(dest, "reading-progress.json"), JSON.stringify({ v: 1, pages: progressPages }))
console.log(`prepare-content: ${variant} variant, ${written} notes, ${dropped.size} dropped -> ${dest}`)
