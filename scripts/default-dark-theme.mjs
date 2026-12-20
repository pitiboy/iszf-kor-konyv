#!/usr/bin/env node
// Make dark the default theme of a built site.
//
// The darkmode plugin picks the visitor's stored choice, else the system preference. We want
// dark unless the visitor chose light, so this post-build step puts a tiny inline script at
// the start of <head> in every HTML file: when no choice is stored yet it stores "dark",
// before the plugin's script reads it. The toggle keeps working and is remembered as before.
//
// Usage: node scripts/default-dark-theme.mjs <public-dir>

import { readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

export const MARKER = "data-default-theme"
export const SNIPPET = `<script ${MARKER}>try{localStorage.getItem("theme")||localStorage.setItem("theme","dark")}catch(e){}</script>`

/** Returns the HTML with the snippet right after <head>, or unchanged if it is already there. */
export function injectDefaultDark(html) {
  if (html.includes(MARKER)) return html
  const m = html.match(/<head(\s[^>]*)?>/i)
  if (!m) return html
  const at = m.index + m[0].length
  return html.slice(0, at) + SNIPPET + html.slice(at)
}

async function* htmlFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* htmlFiles(p)
    else if (entry.name.endsWith(".html")) yield p
  }
}

async function main() {
  const dir = process.argv[2]
  if (!dir) {
    console.error("usage: node scripts/default-dark-theme.mjs <public-dir>")
    process.exit(2)
  }
  let changed = 0
  let total = 0
  for await (const file of htmlFiles(dir)) {
    total++
    const html = await readFile(file, "utf8")
    const out = injectDefaultDark(html)
    if (out !== html) {
      await writeFile(file, out)
      changed++
    }
  }
  console.log(`default-dark-theme: ${changed}/${total} HTML files updated in ${dir}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main()
}
