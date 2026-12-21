import {
  IDLE_MS,
  Manifest,
  PageRecord,
  STORAGE_KEY,
  Store,
  acceptAloud,
  formatDuration,
  readProgress,
  newRecord,
  parseManifest,
  parseStore,
  readDepth,
  resumeTarget,
  statusOf,
  summarize,
} from "./reading-progress-core"

/**
 * Reading progress (#40): how far the reader has got on each page, kept in this browser's
 * localStorage only. It runs only where the build wrote reading-progress.json (internal
 * variant); elsewhere the file is missing and nothing happens.
 *
 * Reader-facing strings are Hungarian on purpose (they are part of the site's text).
 */

const RESUME_KEY = "iszf-reading-resume"
const TICK_MS = 1000
const SAVE_EVERY_TICKS = 5
/** Scroll quiet for this long after a page is shown: its positions are the reader's own. */
const SETTLE_MS = 250

let manifestPromise: Promise<Manifest | null> | undefined
let generation = 0

/** Relative URL prefix to the site root from the current page, e.g. "../" for "a/b". */
const rootUrl = (slug: string) =>
  new URL("../".repeat(Math.max(slug.split("/").length - 1, 0)) || "./", location.href)

function loadManifest(root: URL): Promise<Manifest | null> {
  manifestPromise ??= fetch(new URL("reading-progress.json", root))
    .then((r) => (r.ok ? r.json() : null))
    .then(parseManifest)
    .catch(() => null)
  return manifestPromise
}

function readStore(): Store {
  try {
    return parseStore(localStorage.getItem(STORAGE_KEY))
  } catch {
    return parseStore(null)
  }
}

function writeStore(store: Store) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // storage full or blocked: the page still works, progress is just not kept
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text !== undefined) e.textContent = text
  return e
}

function track(percent: number): HTMLElement {
  const outer = el("div", "rp-track")
  outer.setAttribute("role", "progressbar")
  outer.setAttribute("aria-valuemin", "0")
  outer.setAttribute("aria-valuemax", "100")
  outer.setAttribute("aria-valuenow", String(percent))
  const fill = el("div", "rp-track-fill")
  fill.style.width = `${percent}%`
  outer.append(fill)
  return outer
}

async function init(ev?: CustomEventMap["nav"]) {
  const mine = ++generation
  // Same source as the read-aloud player (nav detail.url == body[data-slug]), so the slug its
  // events carry always compares equal to ours.
  const slug = ev?.detail?.url || document.body.dataset.slug
  if (!slug) return
  const root = rootUrl(slug)
  const manifest = await loadManifest(root)
  if (!manifest || mine !== generation) return
  document.documentElement.dataset.readingProgress = "on"

  const cleanups: Array<() => void> = []
  window.addCleanup(() => {
    cleanups.forEach((fn) => fn())
    generation++
  })

  let store = readStore()
  const info = manifest.pages[slug]
  const words = info?.w ?? 0
  const article = document.querySelector<HTMLElement>("article")
  const now = Date.now()

  // ---- the current page's record -------------------------------------------------------
  let rec: PageRecord | undefined
  if (info) {
    rec = store.pages[slug] ?? newRecord(now)
    rec.lastOpened = now
    rec.updatedAt = now
    store.pages[slug] = rec
    store.last = slug
    writeStore(store)
  }
  let dirty = false
  const save = () => {
    if (!dirty) return
    dirty = false
    // another tab may have written meanwhile: take the other pages from storage
    const fresh = readStore()
    if (rec) fresh.pages[slug] = rec
    fresh.last = store.last
    store = fresh
    writeStore(store)
  }

  // ---- UI pieces that depend on the current state --------------------------------------
  const bar = el("div", "rp-bar")
  bar.id = "rp-bar"
  const book = el("div", "rp-book")
  book.id = "rp-book"
  // The page's status and buttons, twice: under the title, so they can be seen without scrolling
  // (reaching the end of the text is itself what makes a page 100%), and at the end of the text.
  const makeControls = (where: "top" | "bottom") => {
    const box = el("div", `rp-controls rp-controls-${where}`)
    const status = el("span", "rp-status")
    const mark = el("button", "rp-btn", "Olvasottnak jelölöm")
    const reset = el("button", "rp-btn", "Visszaállítom ezt az oldalt")
    mark.type = reset.type = "button"
    box.append(status, mark, reset)
    return { box, status, mark, reset }
  }
  const panels = [makeControls("top"), makeControls("bottom")]
  let topicBox: HTMLElement | undefined
  let homeBox: HTMLElement | undefined

  document.getElementById("rp-bar")?.remove()
  document.getElementById("rp-book")?.remove()
  if (info) document.body.append(bar)
  const pageTitle = document.querySelector(".page-title")
  pageTitle?.insertAdjacentElement("afterend", book)
  cleanups.push(() => {
    bar.remove()
    book.remove()
    for (const panel of panels) panel.box.remove()
    topicBox?.remove()
    homeBox?.remove()
  })

  if (info && article) {
    const h1 = article.querySelector("h1")
    const heading = h1?.closest(".el-h1") ?? h1
    const [top, bottom] = panels
    if (heading) heading.insertAdjacentElement("afterend", top.box)
    else article.prepend(top.box)
    const nav = article.querySelector("nav.page-nav")
    if (nav) nav.insertAdjacentElement("beforebegin", bottom.box)
    else article.append(bottom.box)
  }

  const topicFolder = /^([^/]+)\/index$/.exec(slug)?.[1]
  if (topicFolder && article && Object.values(manifest.pages).some((p) => p.t === topicFolder)) {
    topicBox = el("div", "rp-topic")
    const anchor = article.querySelector(".topic-units") ?? article.querySelector("h1")?.nextSibling
    if (anchor) anchor.parentNode?.insertBefore(topicBox, anchor)
    else article.prepend(topicBox)
  }
  if (slug === "index" && article) {
    homeBox = el("div", "rp-home")
    const h1 = article.querySelector("h1")
    if (h1) h1.insertAdjacentElement("afterend", homeBox)
    else article.prepend(homeBox)
  }

  // ---- slug of a link in the explorer --------------------------------------------------
  const basePath = root.pathname
  const slugOfHref = (href: string | null): string | undefined => {
    if (!href) return undefined
    const path = decodeURIComponent(new URL(href, location.href).pathname)
    if (!path.startsWith(basePath)) return undefined
    return path
      .slice(basePath.length)
      .replace(/\.html$/, "")
      .replace(/\/$/, "")
  }

  function renderExplorer() {
    for (const a of document.querySelectorAll<HTMLAnchorElement>(".explorer a[href]")) {
      const s = slugOfHref(a.getAttribute("href"))
      const page = s !== undefined ? manifest!.pages[s] : undefined
      if (!page) {
        delete a.dataset.rp
        continue
      }
      a.dataset.rp = statusOf(store.pages[s!], page.w)
    }
    // A folder (topic, or unit with its layers) gets the summary of the pages inside it: done
    // when all of them are, started when any is. The folder's own path is not in the DOM, so
    // this reads the marks already set on its links.
    for (const folder of document.querySelectorAll<HTMLElement>(".explorer .nav-folder")) {
      const marks = [...folder.querySelectorAll<HTMLAnchorElement>("a[data-rp]")].map(
        (a) => a.dataset.rp,
      )
      const container = folder.querySelector<HTMLElement>(":scope > .folder-container")
      if (!container) continue
      if (!marks.length) {
        delete container.dataset.rp
        continue
      }
      if (marks.every((m) => m === "done")) container.dataset.rp = "done"
      else if (marks.some((m) => m !== "unread")) container.dataset.rp = "started"
      else delete container.dataset.rp
    }
  }

  /** Where the reader is now (percent of the text on screen): the top bar. */
  let depth = rec?.maxScroll ?? 0
  /** The deepest point that has been on screen this visit; counts as read as time allows. */
  let visible = 0
  function render() {
    const book$ = summarize(store, manifest!)
    book.replaceChildren(
      el("span", "rp-book-label", "A könyvből elolvastad: "),
      el("strong", undefined, `${book$.percent}%`),
    )
    book.title = `${book$.done} / ${book$.total} oldal kész`

    if (info && rec) {
      const st = statusOf(rec, words)
      bar.style.width = `${depth}%`
      bar.dataset.status = st
      const label = { unread: "Nem olvastad", started: "Elkezdted", done: "Elolvastad" }[st]
      for (const panel of panels) {
        panel.status.textContent = `${label} · ${rec.maxScroll}% · ${formatDuration(rec.activeMs)}`
        panel.mark.hidden = st === "done"
        panel.reset.hidden = st === "unread" && !rec.manual
      }
    }

    if (topicBox && topicFolder) {
      const t = summarize(store, manifest!, topicFolder)
      topicBox.replaceChildren(
        el(
          "span",
          "rp-topic-label",
          `Haladásod ebben a témában: ${t.percent}% (${t.done} / ${t.total} oldal)`,
        ),
        track(t.percent),
      )
    }

    if (homeBox) {
      homeBox.replaceChildren()
      const target = resumeTarget(store, manifest!)
      if (target) {
        const page = manifest!.pages[target]
        const pct = store.pages[target].maxScroll
        const link = el("a", "internal rp-resume-link", page.n)
        link.href = new URL(target, root).pathname
        link.addEventListener("click", () => sessionStorage.setItem(RESUME_KEY, target))
        const line = el("div", "rp-home-resume")
        line.append(el("span", "rp-home-label", "Folytasd, ahol abbahagytad: "), link, ` (${pct}%)`)
        homeBox.append(line)
      } else {
        homeBox.append(el("div", "rp-home-label", "Még nem kezdted el a könyvet."))
      }
      const total = summarize(store, manifest!)
      const row = el("div", "rp-home-row")
      row.append(
        el(
          "span",
          undefined,
          `A könyvből elolvastad: ${total.percent}% (${total.done} / ${total.total} oldal)`,
        ),
        track(total.percent),
      )
      const clear = el("button", "rp-btn rp-btn-quiet", "Minden haladás törlése")
      clear.type = "button"
      clear.addEventListener("click", () => {
        if (!confirm("Biztosan törlöd az összes olvasási haladást ebben a böngészőben?")) return
        store = parseStore(null)
        rec = undefined
        writeStore(store)
        location.reload()
      })
      homeBox.append(row, clear)
    }
    renderExplorer()
  }

  // ---- measuring -----------------------------------------------------------------------
  function measure(): number {
    if (!article) return 0
    const a = article.getBoundingClientRect()
    const nav = article.querySelector("nav.page-nav")
    const end = nav ? nav.getBoundingClientRect().top : a.bottom
    return readDepth(window.innerHeight, a.top, end)
  }

  // After an SPA nav, Quartz scrolls the new page to the top, smoothly (html has
  // scroll-behavior: smooth), starting from where the reader was on the page they left. Until
  // that scroll stops, the positions belong to the old page, and measuring them marked every
  // page 100% at once. So depth is measured only once scrolling has been quiet for SETTLE_MS.
  let settled = false
  let settleTimer = 0
  const settleSoon = () => {
    clearTimeout(settleTimer)
    settleTimer = window.setTimeout(() => {
      settled = true
      update()
    }, SETTLE_MS)
  }
  cleanups.push(() => clearTimeout(settleTimer))

  // The page's depth follows what has been on screen, at reading pace (readProgress).
  function grow() {
    if (!rec) return
    const next = readProgress(rec.maxScroll, visible, rec.activeMs, words)
    if (next <= rec.maxScroll) return
    const before = statusOf(rec, words)
    rec.maxScroll = next
    rec.updatedAt = Date.now()
    dirty = true
    if (statusOf(rec, words) !== before) save()
  }

  function update() {
    if (!info || !rec) return
    if (!settled) {
      render()
      return
    }
    depth = measure()
    visible = Math.max(visible, depth)
    grow()
    const doc = document.documentElement
    rec.pos = doc.scrollHeight ? Math.round((window.scrollY / doc.scrollHeight) * 1e4) / 1e4 : 0
    render()
  }

  if (info && rec) {
    let lastActive = Date.now()
    let frame = 0
    const touch = () => {
      lastActive = Date.now()
    }
    const onScroll = () => {
      touch()
      if (!settled) return settleSoon()
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        update()
      })
    }
    const events: Array<[string, EventListener]> = [
      ["scroll", onScroll],
      ["resize", onScroll],
      ["keydown", touch],
      ["pointermove", touch],
      ["touchstart", touch],
      ["wheel", touch],
      ["click", touch],
    ]
    for (const [name, fn] of events) window.addEventListener(name, fn, { passive: true })

    // Read-aloud keeps the reader "active" while speaking (no scroll needed).
    const onReaderActive = () => touch()
    // The player's sentence cursor for this page; events naming another page are dropped.
    const onReadAloud = (e: Event) => {
      if (!rec) return
      const next = acceptAloud((e as CustomEvent).detail, slug)
      if (next === undefined || next === rec.aloud) return
      rec.aloud = next
      rec.updatedAt = Date.now()
      dirty = true
      save()
    }
    window.addEventListener("iszf:reader-active", onReaderActive)
    window.addEventListener("iszf:read-aloud", onReadAloud)

    let ticks = 0
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() - lastActive > IDLE_MS || !rec)
        return
      const before = statusOf(rec, words)
      rec.activeMs += TICK_MS
      rec.updatedAt = Date.now()
      dirty = true
      // more time spent: more of what is already on screen counts as read
      if (settled) grow()
      if (statusOf(rec, words) !== before || ++ticks % SAVE_EVERY_TICKS === 0) save()
      render()
    }, TICK_MS)

    const flush = () => {
      if (rec && document.visibilityState === "hidden") {
        update()
        save()
      }
    }
    const onHide = () => {
      update()
      save()
    }
    document.addEventListener("visibilitychange", flush)
    window.addEventListener("pagehide", onHide)
    cleanups.push(() => {
      for (const [name, fn] of events) window.removeEventListener(name, fn)
      window.removeEventListener("iszf:reader-active", onReaderActive)
      window.removeEventListener("iszf:read-aloud", onReadAloud)
      clearInterval(timer)
      cancelAnimationFrame(frame)
      document.removeEventListener("visibilitychange", flush)
      window.removeEventListener("pagehide", onHide)
      update()
      dirty = true
      save()
    })

    const markRead = () => {
      if (!rec) return
      rec.manual = true
      rec.updatedAt = Date.now()
      dirty = true
      save()
      render()
    }
    const resetPage = () => {
      rec = newRecord(Date.now())
      store.pages[slug] = rec
      depth = 0
      visible = 0
      dirty = true
      save()
      // Pressed at the end of the text, where depth is 100%, measuring there would undo the reset
      // at once. Start the page over: back to the top, and measure once that settles.
      settled = false
      window.scrollTo({ top: 0 })
      settleSoon()
      render()
      // the read-aloud player starts over at sentence 1 too
      window.dispatchEvent(new CustomEvent("iszf:reading-progress-reset", { detail: { slug } }))
    }
    for (const panel of panels) {
      panel.mark.addEventListener("click", markRead)
      panel.reset.addEventListener("click", resetPage)
    }
  }

  // other tabs: refresh the numbers
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return
    store = readStore()
    if (info) rec = store.pages[slug] ?? rec
    render()
  }
  window.addEventListener("storage", onStorage)
  cleanups.push(() => window.removeEventListener("storage", onStorage))

  // the explorer fills in and re-renders on its own: keep its marks current
  const explorer = document.querySelector(".explorer")
  if (explorer) {
    let pending = 0
    const observer = new MutationObserver(() => {
      if (pending) return
      pending = requestAnimationFrame(() => {
        pending = 0
        renderExplorer()
      })
    })
    observer.observe(explorer, { childList: true, subtree: true })
    cleanups.push(() => observer.disconnect())
  }

  const resumePos = rec?.pos ?? 0
  settleSoon()
  update()
  if (!info) render()

  // "Folytasd": jump back to where the reader left the page
  if (info && rec && sessionStorage.getItem(RESUME_KEY) === slug) {
    sessionStorage.removeItem(RESUME_KEY)
    const pos = resumePos
    if (pos > 0) {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          window.scrollTo({ top: pos * document.documentElement.scrollHeight })
        }),
      )
    }
  }
}

document.addEventListener("nav", init)
