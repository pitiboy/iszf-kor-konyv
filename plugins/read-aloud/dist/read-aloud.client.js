// Read-aloud player (browser side). Reads the article sentence by sentence with the browser's
// own speech synthesis (Web Speech API), highlights the current sentence and can repeat it.
// Nothing is sent anywhere by this script; the voice itself is the browser's or the OS's.
;(() => {
  const synth = window.speechSynthesis
  const SKIP = "sup, pre, code, .katex, nav, .page-nav, section[data-footnotes], .footnotes, .read-aloud, script, style"
  const BLOCKS = "h1, h2, h3, h4, h5, h6, p, li, blockquote, td, th, dt, dd"
  const SENTENCE = /[^.!?…]+(?:[.!?…]+["'”»)\]]*|$)\s*/g
  const highlights = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined"

  let sentences = [] // { text, block, range }
  let index = 0
  let playing = false
  let token = 0 // bumps on every cancel, so a stale utterance's events are ignored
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

  function hungarianVoices() {
    return synth.getVoices().filter((v) => v.lang?.toLowerCase().replace("_", "-").startsWith("hu"))
  }

  function pickVoice() {
    const hu = hungarianVoices()
    // the saved choice, then the natural-sounding (neural) voices, then any Hungarian one
    const natural = (v) => /natural|neural|premium|enhanced/i.test(v.name)
    return hu.find((v) => v.name === voiceName) || hu.find(natural) || hu[0] || null
  }

  function setUI(root) {
    const toggle = root.querySelector(".ra-toggle")
    toggle.textContent = playing ? "⏸" : "▶"
    toggle.setAttribute("aria-label", playing ? "Szünet" : "Felolvasás indítása")
    toggle.title = toggle.getAttribute("aria-label")
    root.classList.toggle("is-playing", playing)
    const status = root.querySelector(".ra-status")
    status.textContent = sentences.length ? `${Math.min(index + 1, sentences.length)} / ${sentences.length}` : ""
  }

  function mark() {
    if (!highlights) return
    const s = sentences[index]
    if (s) CSS.highlights.set("read-aloud", new Highlight(s.range))
    else CSS.highlights.delete("read-aloud")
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
    synth.cancel()
  }

  function speak(root) {
    stopSpeech()
    const s = sentences[index]
    if (!s) {
      playing = false
      index = 0
      mark()
      setUI(root)
      return
    }
    const mine = token
    const u = new SpeechSynthesisUtterance(s.text)
    u.lang = "hu-HU"
    u.rate = rate
    const voice = pickVoice()
    if (voice) u.voice = voice
    u.onend = () => {
      if (mine !== token || !playing) return
      index++
      speak(root)
    }
    u.onerror = (e) => {
      if (mine !== token || e.error === "interrupted" || e.error === "canceled") return
      playing = false
      setUI(root)
      root.querySelector(".ra-status").textContent = "Hiba a felolvasásban"
    }
    mark()
    scrollIntoViewIfNeeded()
    setUI(root)
    synth.speak(u)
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

  function setup() {
    const root = document.querySelector(".read-aloud")
    const article = document.querySelector("article")
    stopSpeech()
    playing = false
    index = 0
    if (highlights) CSS.highlights.delete("read-aloud")
    reserveSpace(null)
    if (!root || !article || !synth) return
    sentences = collect(article)
    if (!sentences.length) return
    root.hidden = false

    const rateSelect = root.querySelector('[data-setting="rate"]')
    rateSelect.value = String(rate)
    fillVoices(root)
    setUI(root)
    reserveSpace(root)

    const onClick = (e) => {
      const action = e.target.closest("[data-action]")?.dataset.action
      if (!action) return
      if (action === "toggle") {
        playing = !playing
        if (playing) speak(root)
        else {
          stopSpeech()
          setUI(root)
        }
        return
      }
      if (action === "prev") index = Math.max(0, index - 1)
      if (action === "next") index = Math.min(sentences.length - 1, index + 1)
      // repeat: same index
      playing = true
      speak(root)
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
    const onArticleClick = (e) => {
      if (!playing || e.target.closest("a, button, input, select, .read-aloud")) return
      const block = e.target.closest(BLOCKS)
      const at = document.caretRangeFromPoint?.(e.clientX, e.clientY)
      let found = -1
      if (at) found = sentences.findIndex((s) => s.range.isPointInRange(at.startContainer, at.startOffset))
      if (found < 0 && block) found = sentences.findIndex((s) => s.block === block)
      if (found >= 0) {
        index = found
        speak(root)
      }
    }
    const onVoices = () => {
      fillVoices(root)
      reserveSpace(root)
    }
    const onResize = () => reserveSpace(root)

    root.addEventListener("click", onClick)
    root.addEventListener("change", onChange)
    article.addEventListener("click", onArticleClick)
    synth.addEventListener?.("voiceschanged", onVoices)
    window.addEventListener("resize", onResize)
    window.addCleanup?.(() => {
      root.removeEventListener("click", onClick)
      root.removeEventListener("change", onChange)
      article.removeEventListener("click", onArticleClick)
      synth.removeEventListener?.("voiceschanged", onVoices)
      window.removeEventListener("resize", onResize)
      reserveSpace(null)
      stopSpeech()
      playing = false
    })
  }

  document.addEventListener("nav", setup)
  window.addEventListener("pagehide", () => synth?.cancel())
})()
