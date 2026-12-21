// Read-aloud player (browser side). Reads the article sentence by sentence with the browser's
// own speech synthesis (Web Speech API), highlights the current sentence and can repeat it.
// Nothing is sent anywhere by this script; the voice itself is the browser's or the OS's.
// Bridges to reading progress via window events: iszf:reader-active, iszf:read-aloud.
//
// Where to start (the seek contract):
// - Each page visit (also an SPA nav) starts from scratch: speech stopped, index 0.
// - The only thing that may move the start is this page's own read-aloud cursor in the
//   reading-progress store (`aloud`, the last finished sentence): play continues after it.
//   Scroll depth (stored or live) never picks the sentence.
// - A page listened to the end, or marked read by hand, starts over at sentence 1.
// - The store is consulted once per visit, on the first play; pause/play after that keeps the
//   current sentence (cancel + keep index; SpeechSynthesis.pause() is not used).
;(() => {
  const synth = window.speechSynthesis
  const SKIP = "sup, pre, code, .katex, nav, .page-nav, section[data-footnotes], .footnotes, .read-aloud, script, style"
  const BLOCKS = "h1, h2, h3, h4, h5, h6, p, li, blockquote, td, th, dt, dd"
  const SENTENCE = /[^.!?…]+(?:[.!?…]+["'”»)\]]*|$)\s*/g
  const highlights = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined"

  const STORE_KEY = "iszf-reading-progress:v1" // reading-progress-core.ts STORAGE_KEY
  const DOUBLE_TAP_MS = 300 // two taps closer than this are a double tap
  const SWIPE_MIN = 60 // px sideways for a swipe...
  const SWIPE_EDGE = 24 // ...not starting this close to the screen's edge (the browser's back gesture)
  const OWN_SWIPE = "pre, table, .katex-display, .table-container" // these scroll sideways themselves

  let sentences = [] // { text, block, range }
  let index = 0
  let playing = false
  let startedThisVisit = false // true once the store's cursor was applied (or the user moved)
  let pageSlug = "" // slug for this visit; stamped on aloud events so progress cannot leak
  let token = 0 // bumps on every cancel, so a stale utterance's events are ignored
  let activityTimer = 0
  let setupAbort = null // aborts prior visit's listeners (guards against stacked handlers)
  let rate = Number(localStorage.getItem("read-aloud-rate") || "1")
  let voiceName = localStorage.getItem("read-aloud-voice") || ""

  // Text nodes of a block, minus footnote markers and other skipped parts.
  function textNodes(block) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    const out = []
    for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n)
    return out
  }

  // A DOM position for a character offset in the block's concatenated text.
  function position(nodes, offset) {
    let seen = 0
    for (const node of nodes) {
      const len = node.data.length
      if (offset <= seen + len) return [node, offset - seen]
      seen += len
    }
    const last = nodes[nodes.length - 1]
    return [last, last.data.length]
  }

  function collect(article) {
    const out = []
    const blocks = [...article.querySelectorAll(BLOCKS)].filter(
      // innermost readable blocks only (a li with a p inside is read through its p), nothing skipped
      (b) => !b.closest(SKIP) && !b.querySelector(BLOCKS),
    )
    for (const block of blocks) {
      const nodes = textNodes(block)
      const text = nodes.map((n) => n.data).join("")
      for (const m of text.matchAll(SENTENCE)) {
        const spoken = m[0].replace(/\s+/g, " ").trim()
        if (!/[\p{L}\p{N}]/u.test(spoken)) continue
        const start = m.index + (m[0].length - m[0].trimStart().length)
        const end = m.index + m[0].trimEnd().length
        const range = document.createRange()
        range.setStart(...position(nodes, start))
        range.setEnd(...position(nodes, end))
        out.push({ text: spoken, block, range })
      }
    }
    return out
  }

  // This page's record in the reading-progress store, or null. Only `slug` is looked at.
  function storedPage(slug) {
    if (!slug) return null
    try {
      const data = JSON.parse(localStorage.getItem(STORE_KEY) || "null")
      const rec = data && data.v === 1 && data.pages ? data.pages[slug] : null
      return rec && typeof rec === "object" ? rec : null
    } catch {
      return null
    }
  }

  // Where play starts on this page: after this page's aloud cursor, else sentence 0.
  function resumeIndex(slug, total) {
    if (total <= 0) return 0
    const rec = storedPage(slug)
    if (!rec || rec.manual === true) return 0
    const aloud = rec.aloud
    if (typeof aloud !== "number" || !Number.isFinite(aloud) || aloud < 0) return 0
    const next = Math.floor(aloud) + 1
    return next >= total ? 0 : next // listened to the end: start over
  }

  function hungarianVoices() {
    return synth.getVoices().filter((v) => v.lang?.toLowerCase().replace("_", "-").startsWith("hu"))
  }

  function pickVoice() {
    const hu = hungarianVoices()
    // the saved choice, then the natural-sounding (neural) voices, then any Hungarian one
    const natural = (v) => /natural|neural|premium|enhanced/i.test(v.name)
    return hu.find((v) => v.name === voiceName) || hu.find(natural) || hu[0] || null
  }

  function pulseActive() {
    window.dispatchEvent(new CustomEvent("iszf:reader-active"))
  }

  function startActivityPulse() {
    stopActivityPulse()
    pulseActive()
    activityTimer = window.setInterval(pulseActive, 1000)
  }

  function stopActivityPulse() {
    if (activityTimer) {
      clearInterval(activityTimer)
      activityTimer = 0
    }
  }

  function emitAloud(completedIndex) {
    if (!pageSlug) return
    window.dispatchEvent(
      new CustomEvent("iszf:read-aloud", {
        detail: {
          index: completedIndex,
          total: sentences.length,
          playing,
          slug: pageSlug, // progress handler must ignore events from another page
        },
      }),
    )
  }

  // Keep the screen on while speaking: on a phone a locked screen stops the speech too. Asked for
  // on every state change (setUI); the browser drops the lock when the page is hidden, so it is
  // asked for again when the page comes back while still playing. Unsupported or refused (low
  // battery, not https): the player works as before, the screen may just sleep.
  let wakeLock = null
  let wakePending = false
  function keepAwake(on) {
    const api = window.navigator?.wakeLock
    if (!api) return
    if (!on) {
      const lock = wakeLock
      wakeLock = null
      lock?.release?.().catch?.(() => {})
      return
    }
    if (wakePending || (wakeLock && !wakeLock.released) || document.visibilityState === "hidden") return
    wakePending = true
    Promise.resolve()
      .then(() => api.request("screen"))
      .then(
        (lock) => {
          wakePending = false
          if (playing) wakeLock = lock
          else lock.release?.().catch?.(() => {}) // paused while the request was pending
        },
        () => {
          wakePending = false
        },
      )
  }

  function setUI(root) {
    keepAwake(playing)
    const toggle = root.querySelector(".ra-toggle")
    const startAt = sentences.length ? index : 0
    let label = "Felolvasás indítása"
    if (playing) label = "Szünet"
    else if (startAt > 0) label = "Felolvasás folytatása"
    toggle.textContent = playing ? "⏸" : "▶"
    toggle.setAttribute("aria-label", label)
    toggle.title = label
    root.classList.toggle("is-playing", playing)
    // while playing, a double tap on the text steps a sentence: the browser must not zoom on it
    document.documentElement.classList.toggle("ra-playing", playing)
    const status = root.querySelector(".ra-status")
    status.textContent = sentences.length
      ? `${Math.min(startAt + 1, sentences.length)} / ${sentences.length}`
      : ""
  }

  function mark() {
    if (!highlights) return
    const s = sentences[index]
    if (s) CSS.highlights.set("read-aloud", new Highlight(s.range))
    else CSS.highlights.delete("read-aloud")
  }

  // A short ⏮ / ⏭ on that side of the screen, for a double tap.
  function flash(side) {
    const el = document.createElement("div")
    el.className = `ra-flash ra-flash-${side}`
    el.setAttribute("aria-hidden", "true")
    el.textContent = side === "prev" ? "⏮" : "⏭"
    document.body.append(el)
    window.setTimeout(() => el.remove(), 650)
    window.navigator?.vibrate?.(12)
  }

  function playerClearance() {
    const root = document.querySelector(".read-aloud:not([hidden])")
    if (!root) return 40
    return Math.max(40, window.innerHeight - root.getBoundingClientRect().top + 12)
  }

  function reserveSpace(root) {
    const visible = Boolean(root && !root.hidden)
    const space = visible ? Math.ceil(root.getBoundingClientRect().height + 20) : 0
    document.documentElement.style.setProperty("--read-aloud-space", space ? `${space}px` : "0px")
  }

  function scrollIntoViewIfNeeded() {
    const s = sentences[index]
    if (!s) return
    const r = s.range.getBoundingClientRect()
    if (r.top < 80 || r.bottom > window.innerHeight - playerClearance()) {
      window.scrollBy({ top: r.top - window.innerHeight / 3, behavior: "smooth" })
    }
  }

  function stopSpeech() {
    token++
    try {
      // Some engines won't cancel a paused utterance until resumed.
      synth.resume()
    } catch {
      /* ignore */
    }
    synth.cancel()
  }

  function speak(root) {
    stopSpeech()
    const s = sentences[index]
    if (!s) {
      playing = false
      stopActivityPulse()
      index = 0
      mark()
      setUI(root)
      return
    }
    const mine = token
    const completed = index
    const u = new SpeechSynthesisUtterance(s.text)
    u.lang = "hu-HU"
    u.rate = rate
    const voice = pickVoice()
    if (voice) u.voice = voice
    u.onend = () => {
      // Token bump on pause/cancel drops stale onend — engines must not advance while paused.
      if (mine !== token || !playing) return
      emitAloud(completed)
      pulseActive()
      index++
      speak(root)
    }
    u.onerror = (e) => {
      if (mine !== token || e.error === "interrupted" || e.error === "canceled") return
      playing = false
      stopActivityPulse()
      setUI(root)
      root.querySelector(".ra-status").textContent = "Hiba a felolvasásban"
    }
    pulseActive()
    mark()
    scrollIntoViewIfNeeded()
    setUI(root)
    synth.speak(u)
  }

  // Pause = cancel + keep index. Do NOT use speechSynthesis.pause()/resume(): in Chromium a
  // delayed onend after resume advances the index (felt like "jumping twice as far").
  function pausePlayback(root) {
    playing = false
    stopActivityPulse()
    stopSpeech()
    setUI(root)
  }

  function resumeOrStart(root) {
    // First play of the visit: continue after this page's stored cursor (read fresh, so a
    // "reset this page" since setup counts). Later plays keep the paused sentence.
    if (!startedThisVisit) index = resumeIndex(pageSlug, sentences.length)
    startedThisVisit = true
    playing = true
    startActivityPulse()
    speak(root)
  }

  function fillVoices(root) {
    const select = root.querySelector('[data-setting="voice"]')
    const hu = hungarianVoices()
    select.replaceChildren(
      ...hu.map((v) => {
        const o = document.createElement("option")
        o.value = v.name
        o.textContent = v.name.replace(/^(Microsoft|Google)\s+/, "").replace(/\s*\(.*\)$/, "")
        return o
      }),
    )
    const current = pickVoice()
    if (current) select.value = current.name
    root.querySelector(".ra-voice").hidden = hu.length < 2
    root.classList.toggle("no-hu-voice", hu.length === 0)
  }

  function setup(ev) {
    setupAbort?.abort()
    setupAbort = typeof AbortController !== "undefined" ? new AbortController() : null
    const signal = setupAbort?.signal

    // Prefer the nav event slug — body[data-slug] can lag a tick behind micromorph.
    pageSlug = (ev && ev.detail && ev.detail.url) || document.body.dataset.slug || ""

    const root = document.querySelector(".read-aloud")
    const article = document.querySelector("article")
    stopActivityPulse()
    stopSpeech()
    playing = false
    keepAwake(false)
    startedThisVisit = false
    index = 0 // nothing carries over from the previous page
    if (highlights) CSS.highlights.delete("read-aloud")
    reserveSpace(null)
    if (!root || !article || !synth) return
    sentences = collect(article)
    if (!sentences.length) {
      root.hidden = true
      return
    }
    root.hidden = false
    // Show where play would start; applied for real (re-read) on the first play.
    index = resumeIndex(pageSlug, sentences.length)

    const rateSelect = root.querySelector('[data-setting="rate"]')
    rateSelect.value = String(rate)
    fillVoices(root)
    setUI(root)
    reserveSpace(root)

    const helpDialog = root.querySelector(".ra-keys")
    const act = (action) => {
      if (action === "help") {
        if (helpDialog && !helpDialog.open) helpDialog.showModal?.()
        return
      }
      if (action === "toggle") {
        if (playing) pausePlayback(root)
        else resumeOrStart(root)
        return
      }
      if (action === "prev") index = Math.max(0, index - 1)
      if (action === "next") index = Math.min(sentences.length - 1, index + 1)
      // repeat / prev / next: always (re)start that sentence
      startedThisVisit = true
      playing = true
      startActivityPulse()
      speak(root)
    }
    const onClick = (e) => {
      const action = e.target.closest("[data-action]")?.dataset.action
      if (action) act(action)
    }
    // Jump to a share of the text (0: the start, 0.7: 70%), keeping play or pause.
    const seek = (share) => {
      index = Math.min(sentences.length - 1, Math.floor(sentences.length * share))
      startedThisVisit = true
      if (playing) return speak(root)
      mark()
      scrollIntoViewIfNeeded()
      setUI(root)
    }
    const stepRate = (dir) => {
      const values = [...rateSelect.options].map((o) => Number(o.value))
      const at = values.findIndex((v) => v >= rate)
      const next = values[Math.max(0, Math.min(values.length - 1, (at < 0 ? values.length - 1 : at) + dir))]
      if (next === undefined || next === rate) return
      rate = next
      rateSelect.value = String(rate)
      localStorage.setItem("read-aloud-rate", String(rate))
      if (playing) speak(root)
    }
    // Keyboard shortcuts (listed in the "?" dialog). Never with Ctrl/Cmd/Alt (browser zoom, tab
    // switching), never while typing, and only keys nobody else has handled.
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || root.hidden) return
      const t = e.target
      if (t?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return
      if (helpDialog?.open) return // the dialog closes itself on Esc
      const key = e.key
      if (key === "p" || key === "P") act("toggle")
      else if (key === "ArrowLeft") act("prev")
      else if (key === "ArrowRight") act("next")
      else if (key === "r" || key === "R") act("repeat")
      else if (/^[0-9]$/.test(key)) seek(Number(key) / 10)
      else if (key === "<") stepRate(-1)
      else if (key === ">") stepRate(1)
      else if (key === "?") act("help")
      else return
      e.preventDefault()
    }
    const onHelpClick = (e) => {
      if (e.target === helpDialog) helpDialog.close() // a click on the backdrop
    }
    const onChange = (e) => {
      const setting = e.target.dataset.setting
      if (setting === "rate") {
        rate = Number(e.target.value)
        localStorage.setItem("read-aloud-rate", String(rate))
      }
      if (setting === "voice") {
        voiceName = e.target.value
        localStorage.setItem("read-aloud-voice", voiceName)
      }
      if (playing) speak(root)
    }
    // While reading, a click in the text (not on a link) jumps to that sentence.
    // Touch, while playing: a double tap on the left / right of the text goes to the previous /
    // next sentence (like a video player); the middle does nothing. A swipe left goes to the next
    // sentence, a swipe right to the previous one (like turning a page). A single tap still jumps to
    // the tapped sentence, but only after DOUBLE_TAP_MS, so that a second tap can make it a double.
    let touchStart = null
    let lastTap = null
    let pendingJump = 0
    const onTouchStart = (e) => {
      const t = e.touches?.length === 1 ? e.touches[0] : null
      touchStart = t ? { x: t.clientX, y: t.clientY, at: Date.now() } : null
    }
    const onTouchEnd = (e) => {
      const start = touchStart
      touchStart = null
      const t = e.changedTouches?.[0]
      if (!playing || !start || !t || e.target?.closest?.("a, button, input, select, .read-aloud")) return
      const now = Date.now()
      const dx = t.clientX - start.x
      const dy = t.clientY - start.y
      const w = window.innerWidth
      const sideways = Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > 2 * Math.abs(dy) && now - start.at < 700
      const fromEdge = start.x < SWIPE_EDGE || start.x > w - SWIPE_EDGE
      if (sideways && !fromEdge && !e.target?.closest?.(OWN_SWIPE)) {
        lastTap = null
        window.clearTimeout(pendingJump)
        const side = dx < 0 ? "next" : "prev"
        act(side)
        flash(side)
        return
      }
      if (Math.hypot(dx, dy) > 12 || now - start.at > 400) {
        lastTap = null // a scroll, a swipe or a long press: not a tap
        return
      }
      const prev = lastTap
      if (prev && now - prev.at < DOUBLE_TAP_MS && Math.hypot(t.clientX - prev.x, t.clientY - prev.y) < 48) {
        lastTap = null
        window.clearTimeout(pendingJump)
        e.preventDefault() // no zoom, no second click
        const side = t.clientX < w * 0.4 ? "prev" : t.clientX > w * 0.6 ? "next" : ""
        if (side) {
          act(side)
          flash(side)
        }
        return
      }
      lastTap = { x: t.clientX, y: t.clientY, at: now }
    }
    const jumpTo = (found) => {
      if (!playing || found < 0) return
      index = found
      startedThisVisit = true
      speak(root)
    }
    const onArticleClick = (e) => {
      if (!playing || e.target.closest("a, button, input, select, .read-aloud")) return
      const block = e.target.closest(BLOCKS)
      const at = document.caretRangeFromPoint?.(e.clientX, e.clientY)
      let found = -1
      if (at) found = sentences.findIndex((s) => s.range.isPointInRange(at.startContainer, at.startOffset))
      if (found < 0 && block) found = sentences.findIndex((s) => s.block === block)
      // a tap may be the first half of a double tap: wait to see
      const fromTap = lastTap && Date.now() - lastTap.at < DOUBLE_TAP_MS
      window.clearTimeout(pendingJump)
      if (fromTap) pendingJump = window.setTimeout(() => jumpTo(found), DOUBLE_TAP_MS)
      else jumpTo(found)
    }
    const onVoices = () => {
      fillVoices(root)
      reserveSpace(root)
    }
    const onResize = () => reserveSpace(root)
    // "Reset this page" in reading progress: back to sentence 1; if playing, read on from there.
    const onProgressReset = (e) => {
      if (e.detail?.slug !== pageSlug) return
      index = 0
      if (playing) {
        speak(root)
        return
      }
      startedThisVisit = false
      setUI(root)
    }

    const opts = signal ? { signal } : undefined
    root.addEventListener("click", onClick, opts)
    root.addEventListener("change", onChange, opts)
    article.addEventListener("click", onArticleClick, opts)
    article.addEventListener("touchstart", onTouchStart, signal ? { signal, passive: true } : { passive: true })
    article.addEventListener("touchend", onTouchEnd, signal ? { signal, passive: false } : { passive: false })
    synth.addEventListener?.("voiceschanged", onVoices, opts)
    window.addEventListener("resize", onResize, opts)
    window.addEventListener("iszf:reading-progress-reset", onProgressReset, opts)
    document.addEventListener("keydown", onKey, opts)
    helpDialog?.addEventListener("click", onHelpClick, opts)
    const onVisible = () => {
      if (document.visibilityState === "visible" && playing) keepAwake(true)
    }
    document.addEventListener("visibilitychange", onVisible, opts)
    window.addCleanup?.(() => {
      setupAbort?.abort()
      if (helpDialog?.open) helpDialog.close()
      window.clearTimeout(pendingJump)
      document.documentElement.classList.remove("ra-playing")
      stopActivityPulse()
      reserveSpace(null)
      stopSpeech()
      playing = false
      keepAwake(false)
      startedThisVisit = false
    })
  }

  document.addEventListener("nav", setup)
  window.addEventListener("pagehide", () => {
    stopActivityPulse()
    keepAwake(false)
    synth?.cancel()
  })
})()
