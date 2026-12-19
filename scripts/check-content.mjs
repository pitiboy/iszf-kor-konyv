#!/usr/bin/env node
// A tartalomrepó ellenőrzése. Hibánál 1-es kóddal lép ki, hogy a CI piros legyen.
//
//   node scripts/check-content.mjs <tartalom-mappa>
//
// Ellenőrzi:
//  - minden jegyzetnek van-e frontmattere és title mezője
//  - minden [[hivatkozás]] létező jegyzetre mutat-e
//  - nincs-e két fájl ugyanazzal az URL-lel (pl. mappa/mappa.md és mappa/index.md)
//  - minden lábjegyzet-hivatkozásnak van-e definíciója, és fordítva
//  - minden réteg mellett ott van-e az egysége
import fs from "node:fs"
import path from "node:path"

const root = process.argv[2]
if (!root) { console.error("Használat: check-content.mjs <tartalom-mappa>"); process.exit(2) }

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
const warn = []
const files = walk(root)
const notes = new Set(files.map((f) => f.replace(/\.md$/, "")))
const byBase = new Map()
for (const n of notes) {
  const b = n.split("/").pop()
  byBase.set(b, (byBase.get(b) || []).concat(n))
}

// URL-ütközés: a Quartz a mappa/mappa.md-t a mappa/index.md-vel azonosnak veszi
for (const n of notes) {
  const parts = n.split("/")
  if (parts.length >= 2 && parts.at(-1) === parts.at(-2) && notes.has(parts.slice(0, -1).join("/") + "/index"))
    errors.push(`${n}.md: ugyanarra az URL-re kerül, mint a mappa index.md-je. Nevezd át.`)
}

const LINK = /!?\[\[([^\]|#]*)(#[^\]|]*)?(\|[^\]]*)?\]\]/g
for (const f of files) {
  const text = fs.readFileSync(path.join(root, f), "utf8")
  const fm = text.match(/^---\n([\s\S]*?)\n---/)
  if (!fm) errors.push(`${f}: hiányzik a frontmatter (a --- közötti fejléc).`)
  else if (!/^title:\s*\S/m.test(fm[1])) errors.push(`${f}: hiányzik a title mező.`)

  const body = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "")
  for (const m of body.matchAll(LINK)) {
    const t = m[1].trim().replace(/\.md$/, "")
    if (!t) continue
    const ok = notes.has(t) || notes.has(t + "/index") || (!t.includes("/") && byBase.has(t))
    if (!ok) errors.push(`${f}: nem létező hivatkozás: [[${m[1]}]]`)
  }

  const refs = new Set([...body.matchAll(/\[\^([^\]]+)\](?!:)/g)].map((m) => m[1]))
  const defs = new Set([...body.matchAll(/^\[\^([^\]]+)\]:/gm)].map((m) => m[1]))
  for (const r of refs) if (!defs.has(r)) errors.push(`${f}: a [^${r}] lábjegyzetnek nincs szövege.`)
  for (const d of defs) if (!refs.has(d)) warn.push(`${f}: a [^${d}] lábjegyzetre nem hivatkozik semmi.`)

  const layer = f.match(/^(.*)-(1-megnyilatkozas|2-magyarazat|3-tomor-ontologia)\.md$/)
  if (layer && !notes.has(layer[1])) errors.push(`${f}: nincs hozzá egységjegyzet (${layer[1]}.md).`)
}

for (const w of warn) console.warn("figyelmeztetés: " + w)
for (const e of errors) console.error("HIBA: " + e)
console.log(`check-content: ${files.length} jegyzet, ${errors.length} hiba, ${warn.length} figyelmeztetés`)
process.exit(errors.length ? 1 : 0)
