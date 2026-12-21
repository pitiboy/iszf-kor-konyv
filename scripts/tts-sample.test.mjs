// node --test scripts/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { proseParagraphs, toSpeech } from "./tts-sample.mjs"

const sample = `---\ntitle: "Próba"\n---\n\n# Próba\n\nElső bekezdés **kiemeléssel**[^1] és [[t/e|egy hivatkozással]].\nMásodik sora.\n\n- lista\n\nMásodik bekezdés.\n\n---\nEgység: [[t/e|Egység]] · Másik réteg: [[t/x|X]]\n\nKövetkező egység: [[t/f|F]]\n\n[^1]: lábjegyzet\n`

test("only prose paragraphs are picked: no headings, lists, navigation or footnotes", () => {
  const p = proseParagraphs(sample)
  assert.equal(p.length, 2)
  assert.match(p[1], /^Második bekezdés/)
})

test("markdown is turned into plain text to read", () => {
  assert.equal(toSpeech(proseParagraphs(sample)[0]), "Első bekezdés kiemeléssel és egy hivatkozással. Második sora.")
})

test("escaped brackets are read without the backslash", () => {
  assert.equal(toSpeech("Példa \\[közbevetés\\] itt."), "Példa [közbevetés] itt.")
})
