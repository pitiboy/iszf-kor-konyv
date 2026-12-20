import { test } from "node:test"
import assert from "node:assert/strict"
import { injectDefaultDark, SNIPPET } from "./default-dark-theme.mjs"

test("puts the snippet right after <head>", () => {
  const out = injectDefaultDark(
    "<!DOCTYPE html><html><head><title>x</title></head><body></body></html>",
  )
  assert.equal(
    out,
    `<!DOCTYPE html><html><head>${SNIPPET}<title>x</title></head><body></body></html>`,
  )
})

test("handles <head> with attributes", () => {
  const out = injectDefaultDark('<html><head lang="hu"><meta charset="utf-8"></head></html>')
  assert.ok(out.startsWith(`<html><head lang="hu">${SNIPPET}<meta`))
})

test("is idempotent", () => {
  const once = injectDefaultDark("<html><head></head></html>")
  assert.equal(injectDefaultDark(once), once)
})

test("leaves a file without <head> alone", () => {
  assert.equal(injectDefaultDark("<p>fragment</p>"), "<p>fragment</p>")
})

test("does not match <header>", () => {
  const html = "<div><header>t</header></div>"
  assert.equal(injectDefaultDark(html), html)
})
