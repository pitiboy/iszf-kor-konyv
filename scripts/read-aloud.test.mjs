// node --test scripts/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import { ReadAloud } from "../plugins/read-aloud/dist/index.js"

const CLIENT = new URL("../plugins/read-aloud/dist/read-aloud.client.js", import.meta.url)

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
  for (const label of ["Felolvasás indítása", "Előző mondat", "Mondat ismétlése", "Következő mondat", "Tempó", "Billentyűparancsok", "Lejátszás / szünet"]) {
    assert.ok(src.includes(label), label)
  }
})

test("read-aloud source keeps the seek contract", () => {
  const src = fs.readFileSync(CLIENT, "utf8")
  // the store it reads is the reading-progress one (reading-progress-core.ts STORAGE_KEY)
  assert.match(src, /"iszf-reading-progress:v1"/)
  // scroll never picks the start sentence; pause is cancel + keep index
  assert.doesNotMatch(src, /maxScroll|scrollY|sentenceIndexAtDepth/)
  assert.doesNotMatch(src, /synth\.pause\(\)/)
  assert.match(src, /slug: pageSlug/)
  assert.match(src, /ev\.detail\.url/)
})

// ---- behaviour: the real client in a fake browser -----------------------------------------
// Just enough DOM and Web Speech for the player: an article of one-sentence paragraphs (made-up
// text), a speech engine the test drives by hand, and SPA navs fired as Quartz does.

const STORE_KEY = "iszf-reading-progress:v1"

function fakeElement(extra = {}) {
  const target = new EventTarget()
  return Object.assign(target, {
    hidden: false,
    dataset: {},
    style: { setProperty() {} },
    classList: { toggle() {} },
    setAttribute() {},
    closest: () => null,
    querySelector: () => null,
    getBoundingClientRect: () => ({ top: 500, bottom: 560, height: 60 }),
    ...extra,
  })
}

function browser() {
  const storage = new Map()
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
  }
  const win = new EventTarget()
  const doc = new EventTarget()
  let cleanups = []
  const events = [] // iszf:read-aloud details
  win.addEventListener("iszf:read-aloud", (e) => events.push(e.detail))

  // speech engine: `current` is the utterance being spoken; the test ends it with finish()
  const synth = Object.assign(new EventTarget(), {
    current: null,
    spoken: [],
    speak(u) {
      this.current = u
      this.spoken.push(u.text)
    },
    cancel() {
      const u = this.current
      this.current = null
      u?.onerror?.({ error: "interrupted" })
    },
    resume() {},
    pause() {
      throw new Error("pause() must not be used")
    },
    getVoices: () => [],
  })

  const ui = {
    toggle: fakeElement({ textContent: "", title: "" }),
    status: fakeElement({ textContent: "" }),
    rate: fakeElement({ value: "1", options: ["0.8", "0.9", "1", "1.1", "1.25"].map((value) => ({ value })) }),
    keys: fakeElement({
      open: false,
      showModal() {
        this.open = true
      },
      close() {
        this.open = false
      },
    }),
    voice: fakeElement({ value: "", replaceChildren() {} }),
    voiceBox: fakeElement(),
  }
  const root = fakeElement({
    querySelector: (sel) =>
      ({
        ".ra-toggle": ui.toggle,
        ".ra-status": ui.status,
        '[data-setting="rate"]': ui.rate,
        '[data-setting="voice"]': ui.voice,
        ".ra-voice": ui.voiceBox,
        ".ra-keys": ui.keys,
      })[sel] ?? null,
  })
  let article = null
  const flashes = []
  const htmlClasses = new Set()
  const body = {
    dataset: { slug: "" },
    append: (el) => flashes.push(el.className),
  }

  const document = Object.assign(doc, {
    visibilityState: "visible",
    body,
    documentElement: {
      style: { setProperty() {} },
      classList: {
        toggle: (c, on) => (on ? htmlClasses.add(c) : htmlClasses.delete(c)),
        remove: (c) => htmlClasses.delete(c),
      },
    },
    createElement: () => fakeElement({ className: "", textContent: "", remove() {} }),
    querySelector: (sel) => (sel === "article" ? article : sel.startsWith(".read-aloud") ? root : null),
    createTreeWalker: (block) => {
      let i = -1
      return { nextNode: () => block.nodes[++i] ?? null }
    },
    createRange: () => ({
      setStart() {},
      setEnd() {},
      getBoundingClientRect: () => ({ top: 200, bottom: 220 }),
      isPointInRange: () => false,
    }),
  })
  // Screen Wake Lock: `held` is how many locks are held right now
  const wake = { held: 0, requests: 0, refuse: false }
  const navigator = {
    wakeLock: {
      request() {
        wake.requests++
        if (wake.refuse) return Promise.reject(new Error("NotAllowedError"))
        wake.held++
        const lock = {
          released: false,
          release() {
            if (!this.released) wake.held--
            this.released = true
            return Promise.resolve()
          },
        }
        wake.last = lock
        return Promise.resolve(lock)
      },
    },
  }
  const window = Object.assign(win, {
    navigator,
    speechSynthesis: synth,
    localStorage,
    innerHeight: 800,
    innerWidth: 400,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    scrollBy() {},
    setInterval: () => 1,
    clearInterval() {},
    addCleanup: (fn) => cleanups.push(fn),
  })
  class SpeechSynthesisUtterance {
    constructor(text) {
      this.text = text
    }
  }
  const context = vm.createContext({
    window,
    document,
    localStorage,
    SpeechSynthesisUtterance,
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    CustomEvent,
    AbortController,
    setInterval: () => 1,
    clearInterval() {},
    Number,
    JSON,
    Math,
  })
  vm.runInContext(fs.readFileSync(CLIENT, "utf8"), context)

  const api = {
    synth,
    events,
    ui,
    store: () => JSON.parse(localStorage.getItem(STORE_KEY) || "null"),
    setStore: (pages) => localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, pages })),
    setRaw: (raw) => localStorage.setItem(STORE_KEY, raw),
    /** SPA navigation to `slug`, whose article has `n` sentences. */
    nav(slug, n) {
      cleanups.forEach((fn) => fn()) // Quartz runs the cleanups before the new page
      cleanups = []
      body.dataset.slug = slug
      const blocks = Array.from({ length: n }, (_, i) => {
        const block = fakeElement()
        block.nodes = [{ data: `${slug} mondat ${i + 1}.`, parentElement: block }]
        return block
      })
      article = fakeElement({ querySelectorAll: () => blocks })
      document.dispatchEvent(new CustomEvent("nav", { detail: { url: slug } }))
    },
    /** reading-progress's "reset this page" button. */
    resetPage(slug) {
      window.dispatchEvent(new CustomEvent("iszf:reading-progress-reset", { detail: { slug } }))
    },
    press(action) {
      const ev = new Event("click")
      Object.defineProperty(ev, "target", { value: { closest: () => ({ dataset: { action } }) } })
      root.dispatchEvent(ev)
    },
    /** A key press on the page; returns whether the player took it (preventDefault). */
    key(key, { ctrl = false, meta = false, alt = false, target = null } = {}) {
      const ev = new Event("keydown", { cancelable: true })
      Object.defineProperties(ev, {
        key: { value: key },
        ctrlKey: { value: ctrl },
        metaKey: { value: meta },
        altKey: { value: alt },
        target: { value: target },
      })
      document.dispatchEvent(ev)
      return ev.defaultPrevented
    },
    rate: () => localStorage.getItem("read-aloud-rate"),
    flashes,
    htmlClasses,
    wake,
    document,
    /** The browser hides the page (it drops a wake lock then) or shows it again. */
    setVisible(visible) {
      document.visibilityState = visible ? "visible" : "hidden"
      if (!visible && wake.last && !wake.last.released) {
        wake.last.released = true // dropped by the browser, not by the player
        wake.held--
      }
      document.dispatchEvent(new Event("visibilitychange"))
    },
    /**
     * A finger tap on the article at x (the screen is 400 wide), on the paragraph of sentence `on`
     * (1-based) if given; returns whether the player took it (no click follows then).
     */
    tap(x, { y = 300, move = 0, on = 0 } = {}) {
      const t = { clientX: x, clientY: y }
      const start = new Event("touchstart")
      Object.defineProperty(start, "touches", { value: [t] })
      article.dispatchEvent(start)
      const end = new Event("touchend", { cancelable: true })
      Object.defineProperties(end, {
        changedTouches: { value: [{ clientX: x + move, clientY: y }] },
        target: { value: { closest: () => null } },
      })
      article.dispatchEvent(end)
      if (!end.defaultPrevented) api.clickArticle(on) // the browser's click after a tap
      return end.defaultPrevented
    },
    /** A finger swipe on the article from x by dx (and dy) px; `inside`: on an element matching that. */
    swipe(x, dx, { dy = 0, y = 300, inside = "" } = {}) {
      const start = new Event("touchstart")
      Object.defineProperty(start, "touches", { value: [{ clientX: x, clientY: y }] })
      article.dispatchEvent(start)
      const end = new Event("touchend", { cancelable: true })
      Object.defineProperties(end, {
        changedTouches: { value: [{ clientX: x + dx, clientY: y + dy }] },
        target: { value: { closest: (sel) => (inside && sel.includes(inside) ? {} : null) } },
      })
      article.dispatchEvent(end)
    },
    /** A click on the article, on the paragraph of sentence n (1-based), or on nothing. */
    clickArticle(n = 0) {
      const block = n ? article.querySelectorAll()[n - 1] : null
      const ev = new Event("click")
      Object.defineProperty(ev, "target", {
        value: { closest: (sel) => (sel.startsWith("h1") && block ? block : null) },
      })
      article.dispatchEvent(ev)
    },
    /** The engine finishes the current sentence (onend). */
    finish() {
      const u = synth.current
      synth.current = null
      u.onend()
    },
    /** 1-based sentence the player would start at / is on, from its status line. */
    at: () => Number(ui.status.textContent.split(" / ")[0]),
    playingText: () => synth.current?.text,
  }
  return api
}

// What reading-progress does with the player's events (see acceptAloud in reading-progress-core):
// store the cursor on the page the event names, but only if that is the page being shown.
function attachProgress(b, currentSlug) {
  b.events.length = 0
  return () => {
    for (const d of b.events) {
      if (d.slug !== currentSlug()) continue
      const store = b.store() ?? { v: 1, pages: {} }
      store.pages[d.slug] = { ...(store.pages[d.slug] ?? {}), aloud: d.index }
      b.setStore(store.pages)
    }
    b.events.length = 0
  }
}

test("SPA: listen on A, go to B (starts at 1), back to A (continues after A's cursor)", () => {
  const b = browser()
  let slug = ""
  const flush = attachProgress(b, () => slug)

  b.nav((slug = "a/one"), 10)
  assert.equal(b.at(), 1)
  b.press("toggle")
  assert.equal(b.playingText(), "a/one mondat 1.")
  b.finish()
  b.finish()
  b.finish() // sentences 1–3 done, the 4th is being read
  assert.equal(b.playingText(), "a/one mondat 4.")
  assert.deepEqual(
    b.events.map((e) => [e.slug, e.index]),
    [
      ["a/one", 0],
      ["a/one", 1],
      ["a/one", 2],
    ],
  )
  flush()

  // navigate away mid-sentence: speech stops, and the stopped utterance cannot report anything
  const stale = b.synth.current
  b.nav((slug = "b/two"), 5)
  assert.equal(b.synth.current, null)
  stale.onend?.()
  assert.equal(b.events.length, 0, "no aloud event after leaving the page")
  assert.equal(b.at(), 1, "B shows 1/N")
  assert.equal(b.ui.toggle.title, "Felolvasás indítása")
  b.press("toggle")
  assert.equal(b.playingText(), "b/two mondat 1.", "B plays from its first sentence")
  b.finish()
  flush()

  b.nav((slug = "a/one"), 10)
  assert.equal(b.at(), 4, "A shows where it would continue")
  assert.equal(b.ui.toggle.title, "Felolvasás folytatása")
  b.press("toggle")
  assert.equal(b.playingText(), "a/one mondat 4.")
  assert.equal(b.store().pages["b/two"].aloud, 0)
  assert.equal(b.store().pages["a/one"].aloud, 2)
})

test("scroll depth never moves the start; another page's cursor is irrelevant", () => {
  const b = browser()
  b.setStore({
    "deep/scrolled": { maxScroll: 95, activeMs: 600000, manual: false, pos: 0.9 },
    "other/page": { maxScroll: 40, aloud: 7 },
  })
  b.nav("deep/scrolled", 33)
  assert.equal(b.at(), 1)
  b.press("toggle")
  assert.equal(b.playingText(), "deep/scrolled mondat 1.")
})

test("pause then play stays on the same sentence, even if the engine fires a late onend", () => {
  const b = browser()
  b.nav("a/one", 10)
  b.press("toggle")
  b.finish()
  b.finish()
  const paused = b.synth.current
  assert.equal(paused.text, "a/one mondat 3.")
  b.press("toggle") // pause
  assert.equal(b.synth.current, null)
  paused.onend() // Chromium may deliver this late; it must not advance
  assert.equal(b.at(), 3)
  b.press("toggle") // play
  assert.equal(b.playingText(), "a/one mondat 3.")
  b.press("toggle")
  b.press("toggle")
  assert.equal(b.playingText(), "a/one mondat 3.", "repeated pause/play does not drift")
})

test("the store is read once per visit: pause/play does not re-seek from it", () => {
  const b = browser()
  b.setStore({ "a/one": { maxScroll: 30, aloud: 4 } })
  b.nav("a/one", 10)
  b.press("toggle")
  assert.equal(b.playingText(), "a/one mondat 6.")
  b.press("prev")
  b.press("prev")
  assert.equal(b.playingText(), "a/one mondat 4.")
  b.press("toggle") // pause
  b.setStore({ "a/one": { maxScroll: 30, aloud: 8 } })
  b.press("toggle") // play
  assert.equal(b.playingText(), "a/one mondat 4.")
})

test("a page listened to the end, or marked read, starts over", () => {
  const b = browser()
  b.setStore({ "a/one": { aloud: 9 }, "b/two": { aloud: 2, manual: true } })
  b.nav("a/one", 10)
  assert.equal(b.at(), 1)
  b.nav("b/two", 10)
  assert.equal(b.at(), 1)
})

test("a cursor beyond a shortened page starts over; a damaged store is ignored", () => {
  const b = browser()
  b.setStore({ "a/one": { aloud: 40 }, "b/two": { aloud: "x" } })
  b.nav("a/one", 10)
  assert.equal(b.at(), 1)
  b.nav("b/two", 4)
  assert.equal(b.at(), 1)
  b.setRaw("{not json")
  b.nav("a/one", 10)
  assert.equal(b.at(), 1)
})

test("resetting the page in reading progress makes the player start over", () => {
  const b = browser()
  b.setStore({ "a/one": { aloud: 4 } })
  b.nav("a/one", 10)
  assert.equal(b.at(), 6)
  b.resetPage("b/two") // another page's reset changes nothing here
  assert.equal(b.at(), 6)
  b.setStore({ "a/one": { maxScroll: 0 } })
  b.resetPage("a/one")
  assert.equal(b.at(), 1)
  assert.equal(b.ui.toggle.title, "Felolvasás indítása")
  b.press("toggle")
  assert.equal(b.playingText(), "a/one mondat 1.")
})

test("resetting the page while listening jumps back to sentence 1 and reads on", () => {
  const b = browser()
  b.nav("a/one", 10)
  b.press("toggle")
  b.finish()
  b.finish()
  const old = b.synth.current
  assert.equal(old.text, "a/one mondat 3.")
  b.resetPage("a/one")
  assert.equal(b.playingText(), "a/one mondat 1.")
  old.onend?.() // the cancelled sentence must not move the cursor
  assert.equal(b.playingText(), "a/one mondat 1.")
  b.finish()
  assert.equal(b.playingText(), "a/one mondat 2.")
})

test("finishing the page goes back to sentence 1 and the last event is the last sentence", () => {
  const b = browser()
  b.nav("a/one", 2)
  b.press("toggle")
  b.finish()
  b.finish()
  assert.equal(b.synth.current, null)
  assert.equal(b.at(), 1)
  assert.deepEqual(
    b.events.map((e) => [e.index, e.total]),
    [
      [0, 2],
      [1, 2],
    ],
  )
})

test("the first play reads this page's cursor fresh (it may have changed since the page loaded)", () => {
  const b = browser()
  b.nav("a/one", 10)
  assert.equal(b.at(), 1)
  b.setStore({ "a/one": { aloud: 3 } }) // e.g. listened on in another tab
  b.press("toggle")
  assert.equal(b.playingText(), "a/one mondat 5.")
})

// ---- keyboard shortcuts --------------------------------------------------------------------

test("keys: p plays and pauses, arrows move a sentence, r repeats", () => {
  const b = browser()
  b.nav("a/one", 10)
  assert.equal(b.key("p"), true)
  assert.equal(b.playingText(), "a/one mondat 1.")
  assert.equal(b.key("ArrowRight"), true)
  assert.equal(b.playingText(), "a/one mondat 2.")
  b.key("ArrowRight")
  b.key("ArrowLeft")
  assert.equal(b.playingText(), "a/one mondat 2.")
  b.key("r")
  assert.equal(b.playingText(), "a/one mondat 2.")
  b.key("p") // pause
  assert.equal(b.synth.current, null)
  b.key("p") // play: same sentence
  assert.equal(b.playingText(), "a/one mondat 2.")
})

test("keys: 0 goes to the start, 1-9 to 10-90% of the text, keeping play or pause", () => {
  const b = browser()
  b.nav("a/one", 20)
  b.key("7") // paused: only moves
  assert.equal(b.synth.current, null)
  assert.equal(b.at(), 15)
  b.key("p")
  assert.equal(b.playingText(), "a/one mondat 15.")
  b.key("1") // playing: reads on from there
  assert.equal(b.playingText(), "a/one mondat 3.")
  b.key("0")
  assert.equal(b.playingText(), "a/one mondat 1.")
  b.key("9")
  assert.equal(b.playingText(), "a/one mondat 19.")
})

test("keys: < and > step the speed through the menu's values", () => {
  const b = browser()
  b.nav("a/one", 5)
  b.key(">")
  assert.equal(b.rate(), "1.1")
  b.key(">")
  b.key(">") // already the fastest
  assert.equal(b.rate(), "1.25")
  b.key("<")
  b.key("<")
  b.key("<")
  assert.equal(b.rate(), "0.9")
})

test("keys: ? opens the shortcuts dialog; while it is open other keys do nothing", () => {
  const b = browser()
  b.nav("a/one", 5)
  assert.equal(b.key("?"), true)
  assert.equal(b.ui.keys.open, true)
  b.key("p")
  assert.equal(b.synth.current, null)
  b.ui.keys.close() // Esc: the browser closes a modal dialog itself
  b.key("p")
  assert.equal(b.playingText(), "a/one mondat 1.")
})

test("keys: not taken with Ctrl/Cmd/Alt, while typing, or after another page", () => {
  const b = browser()
  b.nav("a/one", 10)
  assert.equal(b.key("0", { meta: true }), false, "Cmd+0 stays the browser's zoom reset")
  assert.equal(b.key("1", { ctrl: true }), false)
  assert.equal(b.key("p", { alt: true }), false)
  const input = { closest: (sel) => (sel.includes("input") ? input : null) }
  assert.equal(b.key("p", { target: input }), false, "typing in the search box")
  assert.equal(b.key("x"), false, "other keys are left alone")
  assert.equal(b.synth.current, null)
  // after an SPA nav the old page's handler is gone: one press, one action
  b.nav("b/two", 10)
  b.key("p")
  b.key("ArrowRight")
  assert.equal(b.playingText(), "b/two mondat 2.")
})

// ---- touch: double tap left / right ---------------------------------------------------------

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

test("touch: while playing, a double tap on the left / right goes back / on a sentence", () => {
  const b = browser()
  b.nav("a/one", 10)
  b.press("toggle")
  b.press("next")
  b.press("next")
  assert.equal(b.playingText(), "a/one mondat 3.")
  assert.ok(b.htmlClasses.has("ra-playing"), "no double-tap zoom while playing")
  b.tap(350)
  assert.equal(b.tap(352), true)
  assert.equal(b.playingText(), "a/one mondat 4.")
  b.tap(40)
  assert.equal(b.tap(42), true)
  b.tap(40)
  b.tap(40)
  assert.equal(b.playingText(), "a/one mondat 2.")
  assert.deepEqual(b.flashes, ["ra-flash ra-flash-next", "ra-flash ra-flash-prev", "ra-flash ra-flash-prev"])
})

test("touch: the middle, a swipe, taps far apart, or a paused player do nothing", async () => {
  const b = browser()
  b.nav("a/one", 10)
  b.tap(350)
  assert.equal(b.tap(350), false, "paused: the page behaves as usual")
  assert.ok(!b.htmlClasses.has("ra-playing"))
  b.press("toggle")
  b.tap(200)
  b.tap(200) // middle
  assert.equal(b.playingText(), "a/one mondat 1.")
  b.tap(350, { move: 60 }) // a swipe, not a tap
  b.tap(350)
  assert.equal(b.playingText(), "a/one mondat 1.")
  await wait(350)
  b.tap(350)
  await wait(350) // too slow for a double tap
  b.tap(350)
  assert.equal(b.playingText(), "a/one mondat 1.")
  b.press("toggle")
  assert.ok(!b.htmlClasses.has("ra-playing"))
})

test("touch: a single tap on a sentence still jumps there, after the double-tap window", async () => {
  const b = browser()
  b.nav("a/one", 10)
  b.press("toggle")
  b.tap(300, { on: 6 }) // the jump waits: it could still become a double tap
  assert.equal(b.playingText(), "a/one mondat 1.")
  await wait(350)
  assert.equal(b.playingText(), "a/one mondat 6.")
})

test("touch: a double tap cancels the pending single-tap jump", async () => {
  const b = browser()
  b.nav("a/one", 10)
  b.press("toggle")
  b.tap(350, { on: 8 }) // the first tap's click lands on sentence 8...
  b.tap(352) // ...but the second makes it a double tap: next sentence instead
  await wait(350)
  assert.equal(b.playingText(), "a/one mondat 2.")
})

test("a mouse click while playing still jumps at once", () => {
  const b = browser()
  b.nav("a/one", 10)
  b.press("toggle")
  b.clickArticle(5)
  assert.equal(b.playingText(), "a/one mondat 5.")
})

// ---- touch: swipe left / right --------------------------------------------------------------

test("touch: while playing, a swipe left goes to the next sentence, right to the previous", () => {
  const b = browser()
  b.nav("a/one", 10)
  b.press("toggle")
  b.swipe(300, -120)
  b.swipe(300, -120)
  assert.equal(b.playingText(), "a/one mondat 3.")
  b.swipe(100, 150, { dy: 30 })
  assert.equal(b.playingText(), "a/one mondat 2.")
  assert.deepEqual(b.flashes, ["ra-flash ra-flash-next", "ra-flash ra-flash-next", "ra-flash ra-flash-prev"])
})

test("touch: no step for a scroll, a short move, an edge swipe, a table, or a paused player", () => {
  const b = browser()
  b.nav("a/one", 10)
  b.swipe(300, -120) // paused: nothing
  assert.equal(b.synth.current, null)
  b.press("toggle")
  b.swipe(200, -70, { dy: 200 }) // mostly vertical: a scroll
  b.swipe(200, -40) // too short
  b.swipe(390, -150) // from the right edge: the browser's gesture
  b.swipe(10, 150) // from the left edge: the browser's back gesture
  b.swipe(300, -150, { inside: "pre" }) // a code block scrolls sideways itself
  b.swipe(300, -150, { inside: "table" })
  assert.equal(b.playingText(), "a/one mondat 1.")
  assert.equal(b.flashes.length, 0)
})

// ---- screen wake lock -----------------------------------------------------------------------

const settle = () => new Promise((r) => setTimeout(r, 0))

test("wake lock: held while speaking, released on pause, at the end and on leaving the page", async () => {
  const b = browser()
  b.nav("a/one", 2)
  await settle()
  assert.equal(b.wake.held, 0, "not before playing")
  b.press("toggle")
  await settle()
  assert.equal(b.wake.held, 1)
  b.finish() // the next sentence: still the same one lock
  await settle()
  assert.equal(b.wake.held, 1)
  assert.equal(b.wake.requests, 1)
  b.press("toggle") // pause
  await settle()
  assert.equal(b.wake.held, 0)
  b.press("toggle") // play
  await settle()
  assert.equal(b.wake.held, 1)
  b.finish() // the last sentence ends: the page is done
  await settle()
  assert.equal(b.synth.current, null)
  assert.equal(b.wake.held, 0)
  b.press("toggle")
  await settle()
  b.nav("b/two", 3) // SPA nav while playing
  await settle()
  assert.equal(b.wake.held, 0)
})

test("wake lock: asked for again when the page comes back while playing", async () => {
  const b = browser()
  b.nav("a/one", 5)
  b.press("toggle")
  await settle()
  b.setVisible(false)
  assert.equal(b.wake.held, 0)
  b.setVisible(true)
  await settle()
  assert.equal(b.wake.held, 1)
  b.press("toggle")
  b.setVisible(false)
  b.setVisible(true) // paused: no lock
  await settle()
  assert.equal(b.wake.held, 0)
})

test("wake lock: a pause during the pending request leaves no lock; a refusal is harmless", async () => {
  const b = browser()
  b.nav("a/one", 5)
  b.press("toggle")
  b.press("toggle") // paused before the request resolved
  await settle()
  assert.equal(b.wake.held, 0)
  b.wake.refuse = true
  b.press("toggle")
  await settle()
  assert.equal(b.playingText(), "a/one mondat 1.", "still reads")
  assert.equal(b.wake.held, 0)
})
