// Pure logic of the reading-progress feature (#40), without any DOM access, so it can be tested.
// The browser side is reading-progress.inline.ts; the page list comes from the build
// (scripts/prepare-content.mjs writes reading-progress.json, internal variant only).

export const STORAGE_KEY = "iszf-reading-progress:v1"
/** A page counts as read from this depth (percent of the article body) on... */
export const DONE_DEPTH = 90
/** ...if the reader also spent at least this share of the page's estimated reading time on it. */
export const TIME_SHARE = 0.3
const WORDS_PER_MINUTE = 200
const MIN_READ_MS = 8000
/**
 * How much faster than the estimated pace (WORDS_PER_MINUTE) a reader may get through a page and
 * still have it count. The depth reached is capped by the time spent: text that has only been on
 * screen (a short page that fits it, a fast scroll to the end) is not read yet. 1: the page fills
 * up in its estimated reading time, the same pace as the "N perces olvasás" label.
 */
export const MAX_PACE = 1
/** No scroll, key or pointer activity for this long: the reader is not counted as reading. */
export const IDLE_MS = 30_000

export type Status = "unread" | "started" | "done"

/** What is kept per page. Shaped for a later per-user sync (V2): plain values and `updatedAt`. */
export interface PageRecord {
  /** Deepest point reached, percent of the article body (0-100). Only grows. */
  maxScroll: number
  /** Time spent on the page while it was visible and the reader active. */
  activeMs: number
  /** Marked as read by hand. */
  manual: boolean
  lastOpened: number
  updatedAt: number
  /** Scroll position when last seen, as a share of the document height (0-1), to resume. */
  pos: number
  /**
   * Read-aloud cursor: the last sentence the player finished on this page (0-based). The player
   * continues after it on the next visit. Cleared on page reset.
   */
  aloud?: number
}

export interface Store {
  v: 1
  pages: Record<string, PageRecord>
  /** Slug of the page opened last. */
  last?: string
}

export interface ManifestPage {
  /** Topic folder, e.g. "08-egyseg-zavara". */
  t: string
  /** Page title. */
  n: string
  /** Word count. */
  w: number
}

export interface Manifest {
  v: 1
  pages: Record<string, ManifestPage>
}

export const emptyStore = (): Store => ({ v: 1, pages: {} })

export function newRecord(now: number): PageRecord {
  return { maxScroll: 0, activeMs: 0, manual: false, lastOpened: now, updatedAt: now, pos: 0 }
}

/** Estimated reading time share that must be spent on a page: a short pages' floor is 8 s. */
export function minReadMs(words: number): number {
  const readingMs = (Math.max(words, 0) / WORDS_PER_MINUTE) * 60_000
  return Math.max(MIN_READ_MS, Math.round(readingMs * TIME_SHARE))
}

/** Estimated time to read the whole page at WORDS_PER_MINUTE, never under MIN_READ_MS. */
export function fullReadMs(words: number): number {
  return Math.max(MIN_READ_MS, Math.round((Math.max(words, 0) / WORDS_PER_MINUTE) * 60_000))
}

/** The deepest point (percent) the time spent so far allows: reading at up to MAX_PACE. */
export function depthCap(activeMs: number, words: number): number {
  return clamp(Math.floor(((Math.max(activeMs, 0) * MAX_PACE) / fullReadMs(words)) * 100), 0, 100)
}

/**
 * The page's new depth: the deepest point that has been on screen, but no deeper than the time
 * spent allows (depthCap). Never goes back.
 */
export function readProgress(
  maxScroll: number,
  visible: number,
  activeMs: number,
  words: number,
): number {
  return Math.max(maxScroll, Math.min(visible, depthCap(activeMs, words)))
}

export function statusOf(rec: PageRecord | undefined, words: number): Status {
  if (!rec) return "unread"
  if (rec.manual) return "done"
  if (rec.maxScroll >= DONE_DEPTH && rec.activeMs >= minReadMs(words)) return "done"
  return rec.maxScroll > 0 ? "started" : "unread"
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/**
 * How deep the reader is: the viewport's bottom edge against the article body, all in viewport
 * coordinates. `end` is where the text ends (the page navigation, else the article's bottom). A
 * body that is not taller than the viewport counts as fully seen.
 */
export function readDepth(viewportBottom: number, top: number, end: number): number {
  if (end <= top) return 100
  return clamp(Math.round(((viewportBottom - top) / (end - top)) * 100), 0, 100)
}

const num = (v: unknown, lo: number, hi: number, fallback = 0) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback

/** The stored JSON, or an empty store when it is missing or damaged. Fields are range-checked. */
export function parseStore(raw: string | null): Store {
  if (!raw) return emptyStore()
  try {
    const data = JSON.parse(raw)
    if (!data || data.v !== 1 || typeof data.pages !== "object" || !data.pages) return emptyStore()
    const store = emptyStore()
    for (const [slug, r] of Object.entries<any>(data.pages)) {
      if (!r || typeof r !== "object") continue
      const page: PageRecord = {
        maxScroll: Math.round(num(r.maxScroll, 0, 100)),
        activeMs: Math.round(num(r.activeMs, 0, 1e9)),
        manual: r.manual === true,
        lastOpened: num(r.lastOpened, 0, Number.MAX_SAFE_INTEGER),
        updatedAt: num(r.updatedAt, 0, Number.MAX_SAFE_INTEGER),
        pos: num(r.pos, 0, 1),
      }
      if (typeof r.aloud === "number" && Number.isFinite(r.aloud)) {
        page.aloud = Math.round(num(r.aloud, 0, 1e6))
      }
      store.pages[slug] = page
    }
    if (typeof data.last === "string") store.last = data.last
    return store
  } catch {
    return emptyStore()
  }
}

/** Checks the build's page list; null if it is not one. */
export function parseManifest(data: unknown): Manifest | null {
  const m = data as Manifest | null
  if (!m || m.v !== 1 || !m.pages || typeof m.pages !== "object") return null
  return m
}

export interface Summary {
  done: number
  total: number
  /** Whole percent of the pages that are done. */
  percent: number
}

/** Done pages of the whole book, or of one topic folder. */
export function summarize(store: Store, manifest: Manifest, topic?: string): Summary {
  let done = 0
  let total = 0
  for (const [slug, page] of Object.entries(manifest.pages)) {
    if (topic !== undefined && page.t !== topic) continue
    total++
    if (statusOf(store.pages[slug], page.w) === "done") done++
  }
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

/** The page opened last that is not finished yet ("continue where you left off"). */
export function resumeTarget(store: Store, manifest: Manifest): string | undefined {
  let best: string | undefined
  let bestTime = -1
  for (const [slug, rec] of Object.entries(store.pages)) {
    const page = manifest.pages[slug]
    if (!page || rec.maxScroll <= 0) continue
    if (statusOf(rec, page.w) === "done") continue
    if (rec.lastOpened > bestTime) {
      best = slug
      bestTime = rec.lastOpened
    }
  }
  return best
}

/** "3 perc", "45 mp": reading time for the controls. */
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} mp`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} perc` : `${Math.floor(m / 60)} ó ${m % 60} perc`
}

/** What the read-aloud player reports when it finishes a sentence (`iszf:read-aloud`). */
export interface AloudDetail {
  index?: unknown
  total?: unknown
  slug?: unknown
}

/**
 * The read-aloud cursor to store for `slug` from a player event, or undefined to ignore it.
 * The event must name this exact page: one without a slug, or from another page (a stale
 * listener, an SPA race), is dropped so a cursor never lands on the wrong page. The cursor is the
 * last finished sentence, so it may also move back (the listener rewound); the player continues
 * after it on the next visit. Seeking is the player's job and uses only this cursor, never scroll.
 */
export function acceptAloud(detail: AloudDetail | null | undefined, slug: string): number | undefined {
  if (!detail || typeof detail.slug !== "string" || detail.slug !== slug) return undefined
  const idx = detail.index
  if (typeof idx !== "number" || !Number.isFinite(idx) || idx < 0) return undefined
  const total = detail.total
  if (typeof total === "number" && Number.isFinite(total) && idx >= total) return undefined
  return Math.floor(idx)
}
