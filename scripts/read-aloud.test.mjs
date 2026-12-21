// node --test scripts/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import { ReadAloud } from "../plugins/read-aloud/dist/index.js"

test("read-aloud plugin exports a component constructor with its script and styles", () => {
  const component = ReadAloud()
  assert.equal(typeof component, "function")
  assert.match(component.afterDOMLoaded, /speechSynthesis/)
  assert.match(component.css, /::highlight\(read-aloud\)/)
  assert.match(component.css, /position:\s*fixed/)
  const vnode = component({})
  assert.equal(vnode.props.class, "read-aloud")
})

test("read-aloud browser script is valid JavaScript", () => {
  const src = fs.readFileSync(new URL("../plugins/read-aloud/dist/read-aloud.client.js", import.meta.url), "utf8")
  assert.doesNotThrow(() => new vm.Script(src))
})

test("read-aloud labels are Hungarian", () => {
  const src = fs.readFileSync(new URL("../plugins/read-aloud/dist/index.js", import.meta.url), "utf8")
  for (const label of ["Felolvasás indítása", "Előző mondat", "Mondat ismétlése", "Következő mondat", "Tempó"]) {
    assert.ok(src.includes(label), label)
  }
})
