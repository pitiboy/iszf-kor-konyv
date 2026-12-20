#!/usr/bin/env node
// Validates the content repo. Exits with code 1 on any error so CI turns red.
//
//   node scripts/check-content.mjs <content-dir>
//
// Checks:
//  - every note has frontmatter with a title
//  - every [[wikilink]] points to an existing note
//  - no two files map to the same URL (e.g. folder/folder.md next to folder/index.md)
//  - every footnote reference has a definition, and vice versa (unused ones are warnings)
//  - every layer note has its unit note
import fs from "node:fs"
import path from "node:path"

const root = process.argv[2]
if (!root) {
  console.error("Usage: check-content.mjs <content-dir>")
  process.exit(2)
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith(".md")) out.push(path.relative(root, p).split(path.sep).join("/"))
  }
  return out
}

const errors = []
const warnings = []
const files = walk(root)
const notes = new Set(files.map((f) => f.replace(/\.md$/, "")))
const byBasename = new Map()
for (const n of notes) {
  const b = n.split("/").pop()
  byBasename.set(b, (byBasename.get(b) || []).concat(n))
}

// URL collision: Quartz treats folder/folder.md the same as folder/index.md
for (const n of notes) {
  const parts = n.split("/")
  if (
    parts.length >= 2 &&
    parts.at(-1) === parts.at(-2) &&
    notes.has(parts.slice(0, -1).join("/") + "/index")
  )
    errors.push(`${n}.md: same URL as the folder's index.md. Rename it.`)
}

const LINK = /!?\[\[([^\]|#]*)(#[^\]|]*)?(\|[^\]]*)?\]\]/g
const LAYER = /^(.*)-(1-megnyilatkozas|2-magyarazat|3-tomor-ontologia)\.md$/
for (const f of files) {
  const text = fs.readFileSync(path.join(root, f), "utf8")
  const fm = text.match(/^---\n([\s\S]*?)\n---/)
  if (!fm) errors.push(`${f}: missing frontmatter.`)
  else if (!/^title:\s*\S/m.test(fm[1])) errors.push(`${f}: missing title.`)

  const body = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "")
  for (const m of body.matchAll(LINK)) {
    const target = m[1].trim().replace(/\.md$/, "")
    if (!target) continue
    const ok =
      notes.has(target) ||
      notes.has(target + "/index") ||
      (!target.includes("/") && byBasename.has(target))
    if (!ok) errors.push(`${f}: broken link [[${m[1]}]]`)
  }

  const refs = new Set([...body.matchAll(/\[\^([^\]]+)\](?!:)/g)].map((m) => m[1]))
  const defs = new Set([...body.matchAll(/^\[\^([^\]]+)\]:/gm)].map((m) => m[1]))
  for (const r of refs) if (!defs.has(r)) errors.push(`${f}: footnote [^${r}] has no definition.`)
  for (const d of defs) if (!refs.has(d)) warnings.push(`${f}: footnote [^${d}] is never referenced.`)

  const layer = f.match(LAYER)
  if (layer && !notes.has(layer[1])) errors.push(`${f}: unit note ${layer[1]}.md is missing.`)
}

for (const w of warnings) console.warn("warning: " + w)
for (const e of errors) console.error("ERROR: " + e)
console.log(`check-content: ${files.length} notes, ${errors.length} errors, ${warnings.length} warnings`)
process.exit(errors.length ? 1 : 0)
