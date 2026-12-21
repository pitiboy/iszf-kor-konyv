import test, { describe } from "node:test"
import assert from "node:assert"
import {
  DONE_DEPTH,
  Manifest,
  PageRecord,
  Store,
  minReadMs,
  newRecord,
  parseStore,
  readDepth,
  acceptAloud,
  depthCap,
  fullReadMs,
  readProgress,
  resumeTarget,
  statusOf,
  summarize,
} from "./reading-progress-core"

const rec = (o: Partial<PageRecord>): PageRecord => ({ ...newRecord(1000), ...o })
const manifest: Manifest = {
  v: 1,
  pages: {
    "a/one": { t: "a", n: "One", w: 1000 },
    "a/two": { t: "a", n: "Two", w: 50 },
    "b/three": { t: "b", n: "Three", w: 400 },
  },
}

describe("statusOf", () => {
  test("unread without a record or without scrolling", () => {
    assert.equal(statusOf(undefined, 500), "unread")
    assert.equal(statusOf(rec({}), 500), "unread")
  })
  test("started once anything was scrolled", () => {
    assert.equal(statusOf(rec({ maxScroll: 10 }), 500), "started")
  })
  test("a fast scroll to the bottom does not finish a long page", () => {
    assert.equal(statusOf(rec({ maxScroll: 100, activeMs: 3000 }), 2000), "started")
  })
  test("deep enough and long enough is done", () => {
    const ms = minReadMs(2000)
    assert.equal(statusOf(rec({ maxScroll: DONE_DEPTH, activeMs: ms }), 2000), "done")
    assert.equal(statusOf(rec({ maxScroll: DONE_DEPTH - 1, activeMs: ms }), 2000), "started")
    assert.equal(statusOf(rec({ maxScroll: DONE_DEPTH, activeMs: ms - 1 }), 2000), "started")
  })
  test("marked by hand is done", () => {
    assert.equal(statusOf(rec({ manual: true }), 2000), "done")
  })
})

test("minReadMs: 30% of the reading time at 200 words/min, with a floor", () => {
  assert.equal(minReadMs(2000), 0.3 * 10 * 60_000)
  assert.equal(minReadMs(10), 8000)
})

describe("readDepth", () => {
  test("share of the body above the viewport's bottom edge", () => {
    assert.equal(readDepth(500, 100, 900), 50)
    assert.equal(readDepth(50, 100, 900), 0)
    assert.equal(readDepth(2000, 100, 900), 100)
  })
  test("a body shorter than the viewport counts as seen", () => {
    assert.equal(readDepth(800, 100, 100), 100)
  })
})

test("parseStore keeps good data, clamps bad fields and survives garbage", () => {
  assert.deepEqual(parseStore(null), { v: 1, pages: {} })
  assert.deepEqual(parseStore("{nope"), { v: 1, pages: {} })
  assert.deepEqual(parseStore(JSON.stringify({ v: 2, pages: {} })), { v: 1, pages: {} })
  const s = parseStore(
    JSON.stringify({
      v: 1,
      last: "a/one",
      pages: {
        "a/one": { maxScroll: 250, activeMs: -5, manual: "yes", pos: 3, aloud: 4.7 },
        "a/two": { maxScroll: 10, aloud: "nope" },
        x: 5,
      },
    }),
  )
  assert.equal(s.last, "a/one")
  assert.equal(s.pages["a/one"].maxScroll, 100)
  assert.equal(s.pages["a/one"].activeMs, 0)
  assert.equal(s.pages["a/one"].manual, false)
  assert.equal(s.pages["a/one"].pos, 1)
  assert.equal(s.pages["a/one"].aloud, 5)
  assert.equal(s.pages["a/two"].aloud, undefined)
  assert.equal(s.pages.x, undefined)
})

describe("readProgress: depth at reading pace", () => {
  // a 400-word page: 2 minutes at 200 words/min (MAX_PACE 1)
  const words = 400
  test("fullReadMs and depthCap", () => {
    assert.equal(fullReadMs(400), 120_000)
    assert.equal(fullReadMs(0), 8000)
    assert.equal(depthCap(0, words), 0)
    assert.equal(depthCap(30_000, words), 25)
    assert.equal(depthCap(60_000, words), 50)
    assert.equal(depthCap(120_000, words), 100)
    assert.equal(depthCap(600_000, words), 100)
  })
  test("a short page that fits the screen starts at 0, not at what is visible", () => {
    assert.equal(readProgress(0, 91, 0, words), 0)
    assert.equal(readProgress(0, 91, 1200, words), 1)
    assert.equal(readProgress(0, 91, 30_000, words), 25)
    assert.equal(readProgress(50, 91, 120_000, words), 91)
  })
  test("a fast scroll to the end of a long page does not make it read", () => {
    const long = 2200 // 11 minutes
    assert.equal(readProgress(9, 100, 5000, long), 9)
    assert.equal(readProgress(9, 100, 66_000, long), 10)
  })
  test("never deeper than what has been on screen, and never goes back", () => {
    assert.equal(readProgress(0, 30, 600_000, words), 30)
    assert.equal(readProgress(70, 30, 0, words), 70)
  })
})

describe("acceptAloud", () => {
  test("stores the finished sentence of this page", () => {
    assert.equal(acceptAloud({ index: 3, total: 10, slug: "a/one" }, "a/one"), 3)
    assert.equal(acceptAloud({ index: 0, total: 10, slug: "a/one" }, "a/one"), 0)
  })
  test("the cursor may move back (the listener rewound)", () => {
    assert.equal(acceptAloud({ index: 1, total: 10, slug: "a/one" }, "a/one"), 1)
  })
  test("drops events of another page or without a page", () => {
    assert.equal(acceptAloud({ index: 3, total: 10, slug: "b/two" }, "a/one"), undefined)
    assert.equal(acceptAloud({ index: 3, total: 10 }, "a/one"), undefined)
    assert.equal(acceptAloud({ index: 3, slug: "" }, "a/one"), undefined)
    assert.equal(acceptAloud(undefined, "a/one"), undefined)
  })
  test("drops damaged indexes", () => {
    for (const index of [-1, NaN, Infinity, "3", undefined, 10]) {
      assert.equal(acceptAloud({ index, total: 10, slug: "a/one" }, "a/one"), undefined, String(index))
    }
  })
})

test("summarize: book and topic percentages count done pages", () => {
  const store: Store = {
    v: 1,
    pages: { "a/two": rec({ manual: true }), "b/three": rec({ maxScroll: 40 }) },
  }
  assert.deepEqual(summarize(store, manifest), { done: 1, total: 3, percent: 33 })
  assert.deepEqual(summarize(store, manifest, "a"), { done: 1, total: 2, percent: 50 })
  assert.deepEqual(summarize(store, manifest, "b"), { done: 0, total: 1, percent: 0 })
  assert.deepEqual(summarize(store, manifest, "zz"), { done: 0, total: 0, percent: 0 })
})

test("resumeTarget: the last opened unfinished page", () => {
  const store: Store = {
    v: 1,
    pages: {
      "a/one": rec({ maxScroll: 30, lastOpened: 5 }),
      "a/two": rec({ manual: true, lastOpened: 9 }),
      "b/three": rec({ maxScroll: 0, lastOpened: 10 }),
    },
  }
  assert.equal(resumeTarget(store, manifest), "a/one")
  assert.equal(resumeTarget({ v: 1, pages: {} }, manifest), undefined)
})
