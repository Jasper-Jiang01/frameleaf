// uitune Universal Runtime Probe & Apple-Style Direct-Manipulation Inspector
// Works identically inside Web (localhost), Desktop Clients (Electron / Tauri / WebView),
// Real Mobile Devices (touch bottom-sheet + 60fps WebSocket sync), and the Live Playground.
;(() => {
  if (window.__uituneActive) return
  window.__uituneActive = true

  const cfg = window.__UITUNE__ || {}
  const bridgeBase = (cfg.bridgeUrl || '').replace(/\/+$/, '')
  const bridgeToken = cfg.token || ''
  const demoMode = Boolean(cfg.demoMode)
  const isZh = cfg.lang ? cfg.lang === 'zh' : /^zh\b/i.test(navigator.language || '')
  const tr = (zh, en) => (isZh ? zh : en)

  const isDesktopClient = Boolean(
    window.__TAURI__ || window.__TAURI_INTERNALS__ || /Electron/i.test(navigator.userAgent || '')
  )
  const isMobileDevice = () =>
    window.innerWidth < 640 || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')

  function deviceKind() {
    if (isDesktopClient) return 'desktop-client'
    if (isMobileDevice()) return 'mobile'
    return 'web'
  }

  let mode = cfg.startInPick ? 'pick' : 'interact'
  let autoHmr = cfg.autoSync !== undefined ? Boolean(cfg.autoSync) : true
  try {
    if (!demoMode && cfg.autoSync === undefined) {
      const savedAuto = sessionStorage.getItem('__uitune_autohmr')
      if (savedAuto === '0') autoHmr = false
      else if (savedAuto === '1') autoHmr = true
    }
  } catch {}

  let activeTab = 'tune' // 'tune' | 'inspect'
  let selectedEl = null
  let selectedHint = null // { srcAttr, id, tag, text } for React Fast Refresh rebinding
  let hoveredEl = null
  let baselineDesc = null
  let initialOriginDesc = null
  let baselineInlineStyle = ''
  let baselineText = null
  const stagedTweaks = new Map() // prop -> { prop, before, after }
  const appliedTweaks = new Map() // prop -> { prop, before, after } (for true HMR Undo)
  let stagedText = undefined
  let appliedText = undefined
  let scope = 'auto'
  let scopePlan = null
  let expectedTarget = null
  let autoCommitTimer = null
  let verifyTimer = null
  let syncState = 'idle'
  const expectedStyles = new Map()
  let expectedText
  let scrubRafId = 0
  let isScrubbing = false
  let lastSyncedPath = ''
  let appliedOpIds = []
  const clientId = 'ut_' + Math.random().toString(36).slice(2, 10)
  const demoOrigins = new WeakMap()

  // ==========================================================================
  // Apple SwiftUI Preview Visual Overlay (Outline + Soft Padding/Margin Guides)
  // ==========================================================================
  const overlayRoot = document.createElement('div')
  overlayRoot.setAttribute('data-uitune-overlay', '1')
  overlayRoot.setAttribute('data-fl-overlay', '1')
  Object.assign(overlayRoot.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '2147483645'
  })

  function mkLayer(css) {
    const d = document.createElement('div')
    Object.assign(d.style, {
      position: 'fixed',
      pointerEvents: 'none',
      display: 'none',
      boxSizing: 'border-box',
      ...css
    })
    overlayRoot.appendChild(d)
    return d
  }

  const hoverBox = mkLayer({
    border: '1.5px solid rgba(0, 113, 227, 0.65)',
    borderRadius: '6px',
    background: 'rgba(0, 113, 227, 0.04)'
  })
  const selectBox = mkLayer({
    border: '1.5px solid #0071e3',
    borderRadius: '6px',
    boxShadow: '0 0 0 3px rgba(0, 113, 227, 0.14)'
  })
  const padBoxes = [0, 1, 2, 3].map(() => mkLayer({ background: 'rgba(0, 113, 227, 0.12)' }))
  const marBoxes = [0, 1, 2, 3].map(() => mkLayer({ background: 'rgba(255, 149, 0, 0.14)' }))
  const tagBadge = mkLayer({
    background: 'rgba(29, 29, 31, 0.86)',
    backdropFilter: 'saturate(180%) blur(14px)',
    webkitBackdropFilter: 'saturate(180%) blur(14px)',
    color: '#ffffff',
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif',
    fontSize: '11px',
    fontWeight: '500',
    letterSpacing: '-0.01em',
    padding: '3px 8px',
    borderRadius: '999px',
    whiteSpace: 'nowrap',
    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.16), 0 0 0 0.5px rgba(255, 255, 255, 0.18)'
  })
  document.documentElement.appendChild(overlayRoot)

  function isOverlayEl(el) {
    if (el?.nodeType !== 1) return true
    return Boolean(el.closest('[data-uitune-overlay="1"]') || el.closest('[data-fl-overlay="1"]'))
  }

  function isOverlayEvent(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : []
    for (const node of path) {
      if (node?.nodeType === 1 && isOverlayEl(node)) return true
    }
    return isOverlayEl(e.target)
  }

  function pxNum(v) {
    return parseFloat(v) || 0
  }

  function hideBoxModel() {
    selectBox.style.display = 'none'
    tagBadge.style.display = 'none'
    for (const b of padBoxes) b.style.display = 'none'
    for (const b of marBoxes) b.style.display = 'none'
  }

  function setRect(box, l, t, w, h) {
    if (w <= 0.5 || h <= 0.5) {
      box.style.display = 'none'
      return
    }
    Object.assign(box.style, {
      display: 'block',
      left: l + 'px',
      top: t + 'px',
      width: w + 'px',
      height: h + 'px'
    })
  }

  function pageRect(el) {
    const rect = el.getBoundingClientRect()
    const frame = el.ownerDocument === document ? null : el.ownerDocument.defaultView?.frameElement
    if (!frame) return rect
    const box = frame.getBoundingClientRect()
    const sx = box.width / frame.offsetWidth || 1
    const sy = box.height / frame.offsetHeight || 1
    return new DOMRect(
      box.left + (frame.clientLeft + rect.left) * sx,
      box.top + (frame.clientTop + rect.top) * sy,
      rect.width * sx,
      rect.height * sy
    )
  }
  function paintHover(el) {
    if (!el || !el.isConnected) {
      hoverBox.style.display = 'none'
      return
    }
    const r = pageRect(el)
    setRect(hoverBox, r.left, r.top, r.width, r.height)
  }

  function rebindSelectedElIfReplaced() {
    if (!selectedHint) return null
    const doc = selectedHint.frame ? selectedHint.frame.contentDocument : document
    if (!doc || selectedHint.frame?.isConnected === false) return null
    if (selectedEl?.isConnected && selectedEl.ownerDocument === doc) return selectedEl
    let found = null
    if (selectedHint.instance) {
      const matches = doc.querySelectorAll(selectedHint.instance)
      if (matches.length !== 1) return null
      selectedEl = matches[0]
      return selectedEl
    }
    if (selectedHint.id) {
      const byId = doc.getElementById(selectedHint.id)
      if (byId && !isOverlayEl(byId)) found = byId
    }
    if (!found && selectedHint.srcAttr) {
      const list = [...doc.querySelectorAll(`[data-uitune-src="${selectedHint.srcAttr}"]`)].filter(
        (n) => !isOverlayEl(n)
      )
      if (list.length === 1) found = list[0]
      else if (list.length > 1) {
        found = list.find((n) => (n.textContent || '').trim() === selectedHint.text) || list[0]
      }
    }
    if (found) selectedEl = found
    return found
  }

  function paintSelection(el, showGuides = true) {
    const target = el && el.isConnected ? el : rebindSelectedElIfReplaced()
    if (!target || !target.isConnected) {
      hideBoxModel()
      return
    }
    const r = pageRect(target)
    if (!r.width && !r.height) {
      hideBoxModel()
      return
    }
    setRect(selectBox, r.left, r.top, r.width, r.height)

    const comp = componentOf(target)
    const label = `${comp ? comp + ' · ' : ''}${target.tagName.toLowerCase()} · ${Math.round(r.width)} × ${Math.round(r.height)}`
    tagBadge.textContent = label
    tagBadge.style.display = 'block'
    const badgeTop = r.top >= 28 ? r.top - 26 : r.bottom + 6
    tagBadge.style.left = Math.max(8, Math.min(window.innerWidth - 220, r.left)) + 'px'
    tagBadge.style.top = badgeTop + 'px'

    if (!showGuides) {
      for (const b of padBoxes) b.style.display = 'none'
      for (const b of marBoxes) b.style.display = 'none'
      return
    }

    const cs = getComputedStyle(target)
    const pt = pxNum(cs.paddingTop)
    const pr = pxNum(cs.paddingRight)
    const pb = pxNum(cs.paddingBottom)
    const pl = pxNum(cs.paddingLeft)
    setRect(padBoxes[0], r.left, r.top, r.width, pt)
    setRect(padBoxes[1], r.right - pr, r.top + pt, pr, Math.max(0, r.height - pt - pb))
    setRect(padBoxes[2], r.left, r.bottom - pb, r.width, pb)
    setRect(padBoxes[3], r.left, r.top + pt, pl, Math.max(0, r.height - pt - pb))

    const mt = pxNum(cs.marginTop)
    const mr = pxNum(cs.marginRight)
    const mb = pxNum(cs.marginBottom)
    const ml = pxNum(cs.marginLeft)
    setRect(marBoxes[0], r.left - ml, r.top - mt, r.width + ml + mr, mt)
    setRect(marBoxes[1], r.right, r.top, mr, r.height)
    setRect(marBoxes[2], r.left - ml, r.bottom, r.width + ml + mr, mb)
    setRect(marBoxes[3], r.left - ml, r.top, ml, r.height)
  }

  // ==========================================================================
  // Exact Source Resolution (Vite Stamp + React 19 _debugStack + React 18 + Vue 3)
  // ==========================================================================
  function componentOf(el) {
    for (let cur = el; cur; cur = cur.parentElement) {
      const fk = Object.keys(cur).find((k) => k.startsWith('__reactFiber$'))
      if (fk) {
        let f = cur[fk]
        while (f) {
          const fn = typeof f.type === 'function' ? f.type : f.type?.render || f.type?.type
          const name = fn?.displayName || fn?.name
          if (name && /^[A-Z]/.test(name)) return name
          f = f.return
        }
      }
      const vueName = cur.__vueParentComponent?.type?.__name || cur.__vueParentComponent?.type?.name
      if (vueName) return vueName
    }
    return ''
  }

  function parseReact19Stack(stackStr) {
    if (typeof stackStr !== 'string') return null
    const lines = stackStr.split('\n')
    for (const ln of lines) {
      if (ln.includes('node_modules') || ln.includes('/@fs/') || ln.includes('__uitune')) continue
      const m = ln.match(
        /(?:https?:\/\/[^/\s)]+\/|file:\/\/\/?)([^?()\s:]+\.(?:tsx|jsx|ts|js|vue))(?:\?[^:)\s]*)?:(\d+)(?::(\d+))?/i
      )
      if (m) {
        return {
          file: decodeURIComponent(m[1]),
          line: Number(m[2]) || 0,
          col: Number(m[3]) || 0,
          exact: false
        }
      }
    }
    return null
  }

  function parseStampValue(raw) {
    const m = /^(.*?):(\d+)(?::(\d+))?$/.exec(raw || '')
    if (m) {
      return { file: m[1], line: Number(m[2]) || 0, col: Number(m[3]) || 0 }
    }
    return { file: raw || '', line: 0, col: 0 }
  }

  function sourceOf(el) {
    if (el.hasAttribute?.('data-uitune-src')) {
      const parsed = parseStampValue(el.getAttribute('data-uitune-src'))
      return { ...parsed, exact: true }
    }
    const stampedEl = el.closest?.('[data-uitune-src]')
    if (stampedEl) {
      const parsed = parseStampValue(stampedEl.getAttribute('data-uitune-src'))
      return { file: parsed.file, line: parsed.line, col: 0, exact: false }
    }

    for (let cur = el; cur; cur = cur.parentElement) {
      const fk = Object.keys(cur).find((k) => k.startsWith('__reactFiber$'))
      if (fk) {
        let f = cur[fk]
        while (f) {
          const dbg = f._debugSource || f._debugOwner?._debugSource
          if (dbg && typeof dbg.fileName === 'string' && dbg.fileName) {
            return {
              file: dbg.fileName,
              line: Number(dbg.lineNumber) || 0,
              col: Number(dbg.columnNumber) || 0,
              exact: cur === el && Boolean(f._debugSource)
            }
          }
          const stack = f._debugStack?.stack || f._debugOwner?._debugStack?.stack
          const parsed = parseReact19Stack(stack)
          if (parsed) return parsed
          f = f.return
        }
      }
      let comp = cur.__vueParentComponent
      while (comp) {
        if (typeof comp.type?.__file === 'string' && comp.type.__file) {
          return { file: comp.type.__file, line: 0, col: 0, exact: false }
        }
        comp = comp.parent
      }
    }
    return { file: '', line: 0, col: 0, exact: false }
  }

  function cleanClassName(el) {
    const raw = typeof el.className === 'string' ? el.className : el.getAttribute('class') || ''
    return raw.trim().replace(/\s+/g, ' ')
  }

  function collectAncestors(el) {
    const out = []
    let cur = el.parentElement
    while (cur && cur !== document.body && cur !== document.documentElement && out.length < 4) {
      if (cur.id && /^[a-zA-Z_-][\w-]*$/.test(cur.id)) {
        out.push('#' + cur.id)
      } else {
        const cls = cleanClassName(cur)
        if (cls) {
          const semantic = cls
            .split(' ')
            .find((c) => /^[a-zA-Z_-][\w-]*$/.test(c) && !/[:[\]/]/.test(c))
          if (semantic) out.push('.' + semantic)
        }
      }
      cur = cur.parentElement
    }
    return out
  }

  function describe(el) {
    const r = pageRect(el)
    const cs = getComputedStyle(el)
    const src = sourceOf(el)
    const directText =
      el.childNodes.length > 0 && [...el.childNodes].every((n) => n.nodeType === 3)
        ? (el.textContent || '').trim()
        : ''
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      className: cleanClassName(el),
      ancestors: collectAncestors(el),
      text: directText,
      component: componentOf(el),
      sourceFile: src.file || '',
      sourceLine: src.line || 0,
      sourceCol: src.col || 0,
      sourceExact: Boolean(src.exact),
      bounds: {
        left: Math.round(r.left),
        top: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height)
      },
      styles: {
        width: cs.width,
        height: cs.height,
        padding: cs.padding,
        margin: cs.margin,
        gap: cs.gap,
        borderRadius: cs.borderRadius,
        backgroundColor: cs.backgroundColor,
        color: cs.color,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight,
        fontFamily: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
        lineHeight: cs.lineHeight,
        letterSpacing: cs.letterSpacing,
        display: cs.display,
        position: cs.position,
        justifyContent: cs.justifyContent,
        alignItems: cs.alignItems,
        opacity: cs.opacity,
        boxShadow: cs.boxShadow
      }
    }
  }

  // ==========================================================================
  // Real-Time WebSocket Sync (`/__uitune_ws`) for Mobile <-> Mac Studio Panel
  // ==========================================================================
  let ws = null
  function connectWs() {
    if (demoMode || !bridgeToken) return
    try {
      const base = new URL(bridgeBase || '/', window.location.origin)
      const wsProto = base.protocol === 'https:' ? 'wss:' : 'ws:'
      const wsUrl = `${wsProto}//${base.host}/__uitune_ws?token=${encodeURIComponent(bridgeToken)}&kind=${encodeURIComponent(deviceKind())}&route=${encodeURIComponent(location.pathname)}`
      ws = new WebSocket(wsUrl)
      ws.addEventListener('open', () => {
        ws.send(
          JSON.stringify({
            type: 'hello',
            kind: deviceKind(),
            route: location.pathname + location.search
          })
        )
      })
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(ev.data)
          onRemoteMessage(msg)
        } catch {}
      })
      ws.addEventListener('close', () => {
        ws = null
        setTimeout(connectWs, 2500)
      })
    } catch {}
  }

  function broadcastSelection(note = '') {
    if (!selectedEl || !baselineDesc) return
    const pendingTweaks = [...stagedTweaks.values()]
    const committedTweaks = [...appliedTweaks.values()]
    const payload = {
      type: 'selection',
      clientId,
      deviceKind: deviceKind(),
      route: location.pathname + location.search,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scope,
      syncState: demoMode && pendingTweaks.length ? 'preview' : syncState,
      element: baselineDesc,
      tweaks: pendingTweaks.length > 0 ? pendingTweaks : committedTweaks,
      syncedTweaks: syncState === 'synced' ? committedTweaks : [],
      ...(stagedText !== undefined
        ? { nextText: stagedText }
        : appliedText !== undefined
          ? { nextText: appliedText }
          : {}),
      note
    }
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload))
    } else if (!demoMode && bridgeToken) {
      void fetch(bridgeBase + '/selection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': bridgeToken },
        body: JSON.stringify(payload)
      }).catch(() => {})
    }
  }

  // ==========================================================================
  // Apple macOS Sequoia Frosted Vibrancy Inspector HUD (Shadow DOM)
  // ==========================================================================
  const host = document.createElement('div')
  host.id = '__uitune_hud_host'
  host.setAttribute('data-uitune-overlay', '1')
  host.setAttribute('data-fl-overlay', '1')
  document.documentElement.appendChild(host)
  const shadow = host.attachShadow({ mode: 'open' })

  const styleEl = document.createElement('style')
  styleEl.textContent = `
    :host { all: initial; }
    * { box-sizing: border-box; -webkit-font-smoothing: antialiased; }
    .ut-root {
      position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
      font-size: 12px; color: #1d1d1f; user-select: none;
      display: flex; flex-direction: column; align-items: flex-end;
      pointer-events: none;
    }

    /* Floating Apple Capsule Dock */
    .ut-pill {
      pointer-events: auto;
      display: inline-flex; align-items: center; gap: 6px;
      background: rgba(250, 250, 252, 0.86);
      backdrop-filter: saturate(180%) blur(28px);
      -webkit-backdrop-filter: saturate(180%) blur(28px);
      border-radius: 999px;
      padding: 5px 6px 5px 12px;
      box-shadow:
        0 0 0 0.5px rgba(0, 0, 0, 0.10),
        0 10px 30px rgba(0, 0, 0, 0.12),
        0 2px 8px rgba(0, 0, 0, 0.05),
        inset 0 1px 0 rgba(255, 255, 255, 0.85);
    }
    .ut-dot {
      width: 7px; height: 7px; border-radius: 50%; background: #34c759;
      box-shadow: 0 0 0 2.5px rgba(52, 199, 89, 0.18);
    }
    .ut-brand {
      font-weight: 600; letter-spacing: -0.02em; color: #1d1d1f; font-size: 12.5px; margin-right: 2px;
    }

    button {
      all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      gap: 4px; border-radius: 999px; padding: 5px 11px; font-size: 12px; font-weight: 500;
      color: #1d1d1f; background: rgba(0, 0, 0, 0.05);
      transition: background 0.16s ease, color 0.16s ease, transform 0.1s ease, box-shadow 0.16s ease;
    }
    button:hover { background: rgba(0, 0, 0, 0.09); }
    button:active { transform: scale(0.98); }
    button.active {
      background: #0071e3; color: #ffffff;
      box-shadow: 0 2px 8px rgba(0, 113, 227, 0.30);
    }
    button.active:hover { background: #0077ed; }

    /* Main Inspector Panel */
    .ut-panel {
      pointer-events: auto;
      width: 326px; margin-bottom: 10px;
      background: rgba(245, 245, 247, 0.86);
      backdrop-filter: saturate(190%) blur(34px);
      -webkit-backdrop-filter: saturate(190%) blur(34px);
      border-radius: 20px;
      padding: 13px;
      box-shadow:
        0 0 0 0.5px rgba(0, 0, 0, 0.12),
        0 24px 60px rgba(0, 0, 0, 0.16),
        0 6px 18px rgba(0, 0, 0, 0.06),
        inset 0 1px 0 rgba(255, 255, 255, 0.88);
      display: none; flex-direction: column; gap: 10px;
      max-height: calc(100vh - 86px); overflow-y: auto;
    }
    .ut-panel::-webkit-scrollbar { width: 5px; }
    .ut-panel::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.14); border-radius: 99px; }
    .ut-panel.open { display: flex; }

    /* Top Header */
    .ut-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      cursor: grab; padding: 1px 2px 2px;
    }
    .ut-head:active { cursor: grabbing; }
    .ut-title-wrap { min-width: 0; flex: 1; }
    .ut-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .ut-title {
      font-weight: 600; font-size: 13.5px; letter-spacing: -0.015em; color: #1d1d1f;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
    }
    .ut-hmr-toggle {
      display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0;
      font-size: 10.5px; font-weight: 500; padding: 1.5px 7px; border-radius: 999px;
      background: rgba(52, 199, 89, 0.13); color: #15803d;
      cursor: pointer; transition: all 0.15s ease;
    }
    .ut-hmr-toggle.off { background: rgba(0, 0, 0, 0.06); color: #6e6e73; }
    .ut-hmr-toggle i {
      width: 5.5px; height: 5.5px; border-radius: 50%; background: #34c759; display: inline-block;
    }
    .ut-hmr-toggle.off i { background: #86868b; }
    .ut-hmr-toggle.syncing { background: rgba(0, 113, 227, 0.12); color: #0071e3; }
    .ut-hmr-toggle.syncing i { background: #0071e3; }

    .ut-nav-btns { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
    .ut-icon-btn {
      width: 24px; height: 24px; padding: 0; border-radius: 50%;
      font-size: 11.5px; color: #515154; background: rgba(0, 0, 0, 0.055);
    }
    .ut-icon-btn:hover { background: rgba(0, 0, 0, 0.11); color: #1d1d1f; }

    /* macOS Native Segmented Control */
    .ut-tabs {
      display: grid; grid-template-columns: 1fr 1fr; gap: 2px;
      background: rgba(118, 118, 128, 0.12); padding: 2.5px; border-radius: 9px;
    }
    .ut-tab {
      border-radius: 7px; padding: 4.5px 0; font-size: 11.5px; font-weight: 500;
      background: transparent; color: #6e6e73;
    }
    .ut-tab:hover { background: transparent; color: #1d1d1f; }
    .ut-tab.on {
      background: #ffffff; color: #1d1d1f; font-weight: 600;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.10), 0 0 0 0.5px rgba(0, 0, 0, 0.04);
    }

    /* Grouped Apple Inset Cards */
    .ut-sections { display: flex; flex-direction: column; gap: 8px; }
    .ut-group {
      background: rgba(255, 255, 255, 0.84);
      border-radius: 13px;
      padding: 10px 11px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02), inset 0 0 0 0.5px rgba(0, 0, 0, 0.06);
      display: flex; flex-direction: column; gap: 8px;
    }
    .ut-group-hdr {
      display: flex; align-items: center; justify-content: space-between;
      font-size: 10.5px; font-weight: 600; color: #86868b; letter-spacing: 0.01em;
    }
    .ut-group-hint { font-weight: 400; font-size: 10px; color: #a1a1a6; }
    .ut-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .ut-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .ut-field.wide { grid-column: span 2; }
    .ut-lbl {
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; color: #515154; font-weight: 500;
    }
    .ut-lbl.scrub { cursor: ew-resize; }
    .ut-lbl.scrub:hover { color: #0071e3; }
    .ut-scrub-hint {
      font-size: 10px; color: #a1a1a6; font-weight: 400;
    }
    .ut-lbl.scrub:hover .ut-scrub-hint { color: #0071e3; }

    .ut-inp-row { display: flex; align-items: center; gap: 6px; }
    input[type="text"] {
      all: unset; box-sizing: border-box; width: 100%;
      background: rgba(118, 118, 128, 0.08);
      border-radius: 7.5px; padding: 5px 8px; font-size: 12px; color: #1d1d1f;
      font-family: "SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.06);
      transition: background 0.15s ease, box-shadow 0.15s ease;
    }
    input[type="text"].prose-inp {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
    }
    input[type="text"]:hover { background: rgba(118, 118, 128, 0.12); }
    input[type="text"]:focus {
      background: #ffffff;
      box-shadow: inset 0 0 0 1px #0071e3, 0 0 0 3px rgba(0, 113, 227, 0.16);
    }

    /* Apple Circular Color Well */
    .ut-color-well {
      position: relative; width: 24px; height: 24px; border-radius: 50%; flex-shrink: 0;
      box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.14), 0 1px 2px rgba(0, 0, 0, 0.06);
      overflow: hidden; cursor: pointer;
    }
    .ut-color-well input[type="color"] {
      position: absolute; inset: -6px; width: 36px; height: 36px;
      opacity: 0; cursor: pointer; border: 0; padding: 0;
    }

    /* Preset Segmented Pills */
    .ut-chips {
      display: flex; gap: 3px; background: rgba(118, 118, 128, 0.08);
      padding: 2px; border-radius: 7px; margin-top: 1px;
    }
    .ut-chip {
      flex: 1; border-radius: 5.5px; padding: 3px 4px; font-size: 10.5px; font-weight: 500;
      background: transparent; color: #6e6e73;
      font-family: "SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .ut-chip:hover { background: rgba(255, 255, 255, 0.72); color: #1d1d1f; }
    .ut-chip.on {
      background: #ffffff; color: #0071e3; font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }

    /* Inspect Metadata Rows */
    .ut-inspect-card {
      background: rgba(255, 255, 255, 0.84); border-radius: 13px; padding: 6px 11px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02), inset 0 0 0 0.5px rgba(0, 0, 0, 0.06);
      display: flex; flex-direction: column;
    }
    .ut-kv {
      display: flex; justify-content: space-between; align-items: baseline; gap: 10px;
      padding: 6px 0; border-bottom: 0.5px solid rgba(0, 0, 0, 0.06);
      font-size: 11.5px;
    }
    .ut-kv:last-child { border-bottom: none; }
    .ut-kv span:first-child { color: #6e6e73; flex-shrink: 0; }
    .ut-kv span:last-child {
      color: #1d1d1f; text-align: right; word-break: break-all;
      font-family: "SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
    }

    /* Status & Footer Actions */
    .ut-status {
      font-size: 11px; font-weight: 500; color: #15803d;
      background: rgba(52, 199, 89, 0.13);
      border-radius: 9px; padding: 6px 10px;
      display: none; line-height: 1.35;
    }
    .ut-status.warn { color: #b45309; background: rgba(245, 158, 11, 0.14); }
    .ut-status.show { display: block; }

    #utScope:not([hidden]) { display:flex; gap:3px; padding:3px; border-radius:10px; background:#e6e7eb; flex-shrink:0; }
    #utScope button { flex:1; font-size:11px; padding:6px 2px; border-radius:8px; background:transparent; white-space:nowrap; }
    #utScope button[aria-pressed=true] { color:#005dca; background:#fff; box-shadow:0 1px 4px #0002; }
    #utScopeHint { color:#164d94; line-height:1.4; font-size:11px; overflow-wrap:anywhere; margin-top:-5px; }
    #utScopeHint.warn {color:#87410b}
    .ut-trace { border-radius: 10px; background: #edf4ff; padding: 8px 10px; font-size: 11px; color:#23436c; line-height:1.45; }
    .ut-trace summary { cursor:pointer; font-weight:600; }
    .ut-trace.shared { color:#87410b; background:#fff1dc; }
    #utSources { white-space:pre-wrap; overflow-wrap:anywhere; max-height:130px; overflow:auto; margin-top:6px; font:11px/1.6 ui-monospace,monospace; }
    .ut-origin { text-overflow:ellipsis; margin-left:auto; font-size:10px; padding:1px 5px; border-radius:5px; color:#005bb9; background:#0071e312; max-width:78px; white-space:nowrap; overflow:hidden; }
    .ut-origin[aria-pressed=true] { background:#0069d9; color:white; }
    .ut-origin:focus-visible,summary:focus-visible { outline:2px solid #0071e3; }
    .ut-status { overflow-wrap:anywhere; }
    .ut-status.pending { background:#e2ebfa; color:#164d94; }
    .ut-actions { display: flex; align-items: center; gap: 6px; }
    button.primary {
      flex: 1; background: #0071e3; color: #ffffff; font-weight: 500;
      border-radius: 10px; padding: 7.5px 12px; font-size: 12px;
      box-shadow: 0 1px 2px rgba(0, 113, 227, 0.20);
    }
    button.primary:hover { background: #0077ed; }

    @media (max-width: 639px) {
      .ut-root { top: 12px; right: 12px; bottom: auto; left: auto; align-items: flex-end; }
      .ut-panel {
        position: fixed; left: 10px; right: 10px; bottom: 10px;
        width: auto; margin-bottom: 0; max-height: 52vh;
      }
    }
  `

  const rootWrap = document.createElement('div')
  rootWrap.className = 'ut-root'
  rootWrap.innerHTML = `
    <div class="ut-panel" id="utPanel">
      <div class="ut-head" id="utDragHead">
        <div class="ut-title-wrap">
          <div class="ut-title-row">
            <div class="ut-title" id="utTitle">&lt;element&gt;</div>
            <span class="ut-hmr-toggle" id="utHmrToggle" title="${tr('已开启实时同步：动态调参松手即写回源码并触发 HMR（点击可暂停为手动同步）', 'Real-time sync active: edits auto-write 1-line diffs & trigger HMR (click to pause)')}">
              <i></i><span id="utHmrLabel">${tr('实时同步', 'Live Sync')}</span>
            </span>
          </div>
        </div>
        <div class="ut-nav-btns">
          <button class="ut-icon-btn" id="utResetBtn" title="${tr('重置参数', 'Reset parameters')}">↺</button>
          <button class="ut-icon-btn" id="utCloseBtn" title="${tr('关闭面板 (Esc)', 'Close (Esc)')}">✕</button>
        </div>
      </div>
      <div class="ut-tabs">
        <button class="ut-tab on" id="utTabTune">${tr('外观样式', 'Appearance')}</button>
        <button class="ut-tab" id="utTabInspect">${tr('元素属性', 'Inspect')}</button>
      </div>
      <div id="utScope" role="group" aria-label="${tr('修改范围', 'Edit scope')}"><button type="button" data-scope="auto">${tr('自动', 'Auto')}</button><button type="button" data-scope="instance">${tr('当前实例', 'Instance')}</button><button type="button" data-scope="component">${tr('整个组件', 'Component')}</button><button type="button" data-scope="global">${tr('全局变量', 'Global')}</button></div><div id="utScopeHint" hidden></div>
      <details class="ut-trace" id="utTrace"><summary id="utImpact"></summary><div id="utSources"></div></details>
      <div class="ut-sections" id="utTuneBody"></div>
      <div class="ut-inspect-card" id="utInspectBody" style="display:none"></div>
      <div class="ut-status" id="utStatus" role="status"></div>
      <div class="ut-actions" id="utActionsWrap">
        <button class="primary" id="utApplyBtn">${tr('确定同步', 'Confirm & Sync')}</button>
      </div>
    </div>
    <div class="ut-pill">
      <span style="display:inline-flex;align-items:center;gap:6px">
        <span class="ut-dot"></span>
        <span class="ut-brand">uitune</span>
      </span>
      <span style="display:inline-flex;align-items:center;gap:5px">
        <button id="utPickBtn" title="${tr('开启后直接左键点选任意元素；按 Esc 恢复页面交互', 'Left-click any element to tune; press Esc to interact')}">
          ${tr('点选调参', 'Pick')}
        </button>
      </span>
    </div>
  `
  shadow.append(styleEl, rootWrap)

  const panelEl = shadow.getElementById('utPanel')
  const dragHead = shadow.getElementById('utDragHead')
  const titleEl = shadow.getElementById('utTitle')
  const hmrToggleEl = shadow.getElementById('utHmrToggle')
  const hmrLabelEl = shadow.getElementById('utHmrLabel')
  const tuneBody = shadow.getElementById('utTuneBody')
  const inspectBody = shadow.getElementById('utInspectBody')
  const tabTuneBtn = shadow.getElementById('utTabTune')
  const tabInspectBtn = shadow.getElementById('utTabInspect')
  const statusEl = shadow.getElementById('utStatus')
  const pickBtn = shadow.getElementById('utPickBtn')
  const closeBtn = shadow.getElementById('utCloseBtn')
  const actionsWrap = shadow.getElementById('utActionsWrap')
  const applyBtn = shadow.getElementById('utApplyBtn')
  const resetBtn = shadow.getElementById('utResetBtn')

  function renderHmrToggleState(syncing = false) {
    hmrToggleEl.classList.toggle('off', (!autoHmr || scope === 'global') && !syncing)
    hmrToggleEl.classList.toggle('syncing', syncing)
    hmrLabelEl.textContent = syncing
      ? tr('同步中…', 'Syncing…')
      : autoHmr && scope !== 'global'
        ? tr('实时同步', 'Live Sync')
        : tr('手动同步', 'Manual')
    if (applyBtn) {
      applyBtn.textContent = syncing
        ? tr('正在同步…', 'Syncing…')
        : scope === 'global'
          ? tr('确认修改全局变量', 'Confirm global change')
          : tr('确定同步', 'Confirm & Sync')
    }
  }
  renderHmrToggleState(false)

  hmrToggleEl.addEventListener('click', (e) => {
    e.stopPropagation()
    if (scope === 'global') return
    autoHmr = !autoHmr
    if (!autoHmr && autoCommitTimer) {
      clearTimeout(autoCommitTimer)
      autoCommitTimer = null
    }
    try {
      sessionStorage.setItem('__uitune_autohmr', autoHmr ? '1' : '0')
    } catch {}
    renderHmrToggleState(false)
    if (scope !== 'global' && autoHmr && (stagedTweaks.size > 0 || stagedText !== undefined)) {
      scheduleAutoCommit(80)
    }
  })

  // Draggable HUD positioning on desktop (with auto-dodge when element is under bottom-right HUD)
  let dragOffset = { x: 0, y: 0 }
  let userDraggedHud = false
  dragHead.addEventListener('pointerdown', (e) => {
    if (isMobileDevice() || e.target.closest('button') || e.target.closest('#utHmrToggle')) return
    userDraggedHud = true
    const startX = e.clientX - dragOffset.x
    const startY = e.clientY - dragOffset.y
    dragHead.setPointerCapture(e.pointerId)
    const onMove = (me) => {
      dragOffset.x = me.clientX - startX
      dragOffset.y = me.clientY - startY
      rootWrap.style.transform = `translate(${dragOffset.x}px, ${dragOffset.y}px)`
    }
    const onUp = () => {
      dragHead.removeEventListener('pointermove', onMove)
      dragHead.removeEventListener('pointerup', onUp)
    }
    dragHead.addEventListener('pointermove', onMove)
    dragHead.addEventListener('pointerup', onUp)
  })

  function autoPositionHudFor(el) {
    if (userDraggedHud || isMobileDevice() || !el) return
    const r = pageRect(el)
    const overlapsRightBottom =
      r.right > window.innerWidth - 360 && r.bottom > Math.max(120, window.innerHeight - 540)
    const targetX = overlapsRightBottom ? -Math.max(0, window.innerWidth - 362) : 0
    if (dragOffset.x !== targetX) {
      dragOffset.x = targetX
      dragOffset.y = 0
      rootWrap.style.transform = targetX ? `translate(${targetX}px, 0px)` : ''
    }
  }

  function showStatus(msg, warn = false) {
    statusEl.dataset.state = syncState
    statusEl.textContent = msg
    statusEl.className = 'ut-status show' + (warn ? ' warn' : '')
  }

  function clearStatus() {
    statusEl.dataset.state = syncState
    statusEl.className = 'ut-status'
    statusEl.textContent = ''
  }

  function switchTab(next) {
    activeTab = next
    tabTuneBtn.classList.toggle('on', next === 'tune')
    tabInspectBtn.classList.toggle('on', next === 'inspect')
    tuneBody.style.display = next === 'tune' ? 'flex' : 'none'
    inspectBody.style.display = next === 'inspect' ? 'flex' : 'none'
    const target = rebindSelectedElIfReplaced()
    if (next === 'inspect' && target) renderInspectTab(target)
  }

  tabTuneBtn.addEventListener('click', () => switchTab('tune'))
  tabInspectBtn.addEventListener('click', () => switchTab('inspect'))

  function setPickMode(nextPick) {
    mode = nextPick ? 'pick' : 'interact'
    pickBtn.classList.toggle('active', mode === 'pick')
    pickBtn.textContent =
      mode === 'pick' ? tr('点选中 · Esc 交互', 'Picking · Esc') : tr('点选调参', 'Pick')
    if (mode !== 'pick') hoverBox.style.display = 'none'
    try {
      if (!demoMode) sessionStorage.setItem('__uitune_pick', mode === 'pick' ? '1' : '0')
    } catch {}
  }

  try {
    if (!demoMode && cfg.startInPick === undefined) {
      const saved = sessionStorage.getItem('__uitune_pick')
      if (saved === '1') mode = 'pick'
    }
  } catch {}
  setPickMode(mode === 'pick')

  pickBtn.addEventListener('click', () => setPickMode(mode !== 'pick'))

  // Keep previews out of the framework's inline style. HMR can update or replace
  // the node without a delayed cleanup restoring old React/Vue values.
  const previewAttr = 'data-uitune-' + clientId
  let previewNode = null
  let previewSheet = null
  function clearPreview() {
    previewNode?.removeAttribute(previewAttr)
    previewSheet?.remove()
    previewSheet = previewNode = null
  }
  function previewStyle(target) {
    if (demoMode) return target.style
    if (previewNode !== target) {
      clearPreview()
      previewNode = target
      target.setAttribute(previewAttr, '')
      previewSheet = target.ownerDocument.createElement('style')
      target.ownerDocument.head.append(previewSheet)
      previewSheet.sheet.insertRule(
        '[' + previewAttr + ']:is(#' + clientId + ',*){transition:none!important}'
      )
    }
    return previewSheet.sheet.cssRules[0].style
  }

  const traceBox = shadow.getElementById('utTrace')
  const impact = shadow.getElementById('utImpact')
  const sourcesBox = shadow.getElementById('utSources')
  let trace,
    activeProp = 'border-radius'

  const scopeBar = shadow.getElementById('utScope')
  const scopeHint = shadow.getElementById('utScopeHint')
  scopeBar.hidden = demoMode
  scopeHint.hidden = demoMode
  // Some galleries clone Vite styles into blank frames at mount. Only forward
  // a real HMR update from the identical original sheet, never a draft value.
  const clonedPaths = new Set()
  function followCopies(path) {
    const selector = 'style[data-vite-dev-id="' + CSS.escape(path) + '"]'
    const source = document.head.querySelector(selector)
    if (!source) return
    const before = source.textContent
    const copies = []
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = frame.contentDocument
      if (doc?.URL !== 'about:blank' || doc.defaultView?.__uituneActive) continue
      for (const style of doc.head?.querySelectorAll(selector) || []) {
        if (style.textContent === before) copies.push(style)
      }
    }
    if (!copies.length) return
    clonedPaths.add(path)
    const observer = new MutationObserver(() => {
      const next = source.textContent
      if (!source.isConnected || !next || next === before) return
      observer.disconnect()
      for (const copy of copies)
        if (copy.isConnected && copy.textContent === before) copy.textContent = next
    })
    observer.observe(source, { childList: true, characterData: true, subtree: true })
    setTimeout(() => observer.disconnect(), 6000)
  }

  function instanceSelector(el) {
    // Never address a list item by its position. Reordering would move the edit.
    const doc = el.ownerDocument
    for (let cur = el; cur && cur !== doc.body; cur = cur.parentElement) {
      const anchors = []
      if (
        /^[A-Za-z_][\w-]*$/.test(cur.id) &&
        (cur === el || !/^(?:app|root|__next)$/i.test(cur.id))
      )
        anchors.push('#' + cur.id)
      for (const key of ['data-id', 'data-key', 'data-testid', 'href']) {
        const v = cur.getAttribute(key)
        if (v && /^[\w./-]+$/.test(v) && (key !== 'href' || v.startsWith('/')))
          anchors.push('[' + key + '="' + v + '"]')
      }
      for (const anchor of anchors) {
        if (cur === el) {
          if (doc.querySelectorAll(anchor).length === 1) return anchor
          continue
        }
        const tag = el.localName
        const parts = [
          ...Array.from(el.classList)
            .filter((c) => /^[A-Za-z_][\w-]*$/.test(c))
            .map((c) => tag + '.' + c),
          tag
        ]
        for (const part of parts) {
          const sel = anchor + ' ' + part
          if (doc.querySelectorAll(sel).length === 1) return sel
        }
      }
    }
    return ''
  }
  function tokenFor(el, scan, prop) {
    const item = scan.winners.get(prop)
    const name = !item?.uncertain && /^var\(\s*(--[\w-]+)\s*\)$/.exec(item?.value?.trim())?.[1]
    if (!name) return null
    const doc = el.ownerDocument
    let defs
    try {
      defs = scan.tokens.filter((d) => d.style.getPropertyValue(name) && el.closest(d.selector))
    } catch {
      return null
    }
    if (defs.length !== 1 || !/^(?:html|:root|:root,\s*:host)$/.test(defs[0].selector)) return null
    const { style, path } = defs[0]
    const value = style.getPropertyValue(name).trim()
    const view = doc.defaultView
    if (
      !/\.css(?:\?|$)/i.test(path) ||
      view.getComputedStyle(el).getPropertyValue(name).trim() !== value ||
      view.getComputedStyle(doc.documentElement).getPropertyValue(name).trim() !== value
    )
      return null
    for (let cur = el; cur; cur = cur.parentElement)
      if (cur.style?.getPropertyValue(name)) return null
    return { name, value, path, prop }
  }
  function planFor(el, scan, prop) {
    if (!el || !scan || !baselineDesc?.sourceExact || !baselineDesc.sourceLine) return null
    if (scope === 'global') return tokenFor(el, scan, prop)
    if (scope === 'instance') {
      const selector = instanceSelector(el)
      const path = /\.vue$/i.test(baselineDesc.sourceFile)
        ? baselineDesc.sourceFile
        : scan.sheetPaths[0]
      return selector && path ? { selector, path, count: 1 } : null
    }
    return { path: baselineDesc.sourceFile }
  }
  function updateScope() {
    if (demoMode || !trace || !selectedEl) return
    for (const b of scopeBar.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.scope === scope))
    scopeHint.hidden = scope === 'auto'
    const prose = tuneBody.querySelector('.prose-inp')
    if (prose) prose.disabled = scope === 'instance' || scope === 'global'
    if (scope === 'auto') return
    const prop = stagedTweaks.keys().next().value || activeProp
    const dest = scopePlan || planFor(selectedEl, trace, prop)
    scopeHint.title = dest?.path || ''
    const file = dest?.path?.split('?')[0].split('/').slice(-2).join('/')
    scopeHint.classList.toggle('warn', !dest || scope === 'global')
    if (scope === 'global') {
      scopeHint.textContent = dest
        ? tr('确认后影响所有引用 · ', 'All uses on confirmation · ') +
          dest.name +
          ' = ' +
          dest.value +
          (stagedTweaks.has(prop) ? ' → ' + stagedTweaks.get(prop).after : '') +
          ' · ' +
          file
        : tr('请选择直接引用全局变量的属性。', 'Choose a property using a direct global variable.')
    } else if (scope === 'instance') {
      scopeHint.textContent = dest
        ? tr('仅当前匹配 · ', 'One match · ') + dest.selector + ' · ' + file
        : tr(
            '需要唯一 ID、数据标识或链接及可写样式表。',
            'Needs a unique ID, data key or link and an editable sheet.'
          )
    } else
      scopeHint.textContent = dest
        ? tr('同一模板位置的全部实例 · ', 'All instances of this template · ') +
          file +
          ':' +
          baselineDesc.sourceLine
        : tr('需要精确的模板位置。', 'An exact template location is required.')
  }
  scopeBar.addEventListener('click', (event) => {
    const next = event.target.closest('button')?.dataset.scope
    if (!next || next === scope) return
    if (stagedTweaks.size || stagedText !== undefined || syncState === 'checking') {
      showStatus(tr('请先完成同步或重置草稿。', 'Finish syncing or reset the draft first.'), true)
      return
    }
    scope = next
    scopePlan = null
    if (syncState === 'idle') clearStatus()
    if (scope === 'global') void refreshTrace(selectedEl)
    else showTrace(activeProp)
    renderHmrToggleState()
    broadcastSelection()
  })

  // Project matching selectors onto private properties. Let the browser resolve
  // specificity, source order and !important without rewriting application CSS.
  function scanStyles(el) {
    const doc = el.ownerDocument,
      view = doc.defaultView
    const tokens = [],
      sheetPaths = []
    const rules = [],
      candidates = new Map()
    let incomplete = false
    function collect(style, rule) {
      for (const { prop } of ALL_CONTROLS) {
        const value = style.getPropertyValue(prop)
        if (!value) continue
        if (!candidates.has(prop)) candidates.set(prop, [])
        candidates
          .get(prop)
          .push({ rule, prop, value, important: !!style.getPropertyPriority(prop) })
      }
    }
    function visit(list, path, media = [], layer = false) {
      for (const rule of list) {
        if (rule.selectorText) {
          if (rule.cssRules?.length) incomplete = true
          try {
            if (scope === 'global')
              tokens.push({ selector: rule.selectorText, style: rule.style, path })
            if (!el.matches(rule.selectorText)) continue
            const raw = rule.selectorText
            const entry = {
              path,
              raw,
              selector: raw.replace(/\[data-v-[\w-]+\]/gi, ''),
              media: media.join('|'),
              layer,
              wins: []
            }
            rules.push(entry)
            collect(rule.style, entry)
          } catch {}
        } else if (rule.media && view.matchMedia(rule.media.mediaText).matches) {
          if (rule.cssRules) visit(rule.cssRules, path, [...media, rule.media.mediaText], layer)
        } else if (rule.constructor.name === 'CSSSupportsRule') {
          if (view.CSS.supports(rule.conditionText)) visit(rule.cssRules, path, media, layer)
        } else if (rule.constructor.name === 'CSSLayerBlockRule')
          visit(rule.cssRules, path, media, true)
        else if (
          ['CSSImportRule', 'CSSContainerRule', 'CSSScopeRule'].includes(rule.constructor.name)
        )
          incomplete = true
      }
    }
    for (const sheet of doc.styleSheets) {
      if (sheet.disabled || sheet.ownerNode === previewSheet) continue
      if (sheet.media.mediaText && !view.matchMedia(sheet.media.mediaText).matches) continue
      try {
        const path = sheet.ownerNode?.getAttribute('data-vite-dev-id') || sheet.href || ''
        if (
          /\.css(?:\?|$)/i.test(path) &&
          !/(?:node_modules|\.module\.css|virtual:|__uno|\/@id\/|\0)/i.test(path)
        )
          sheetPaths.push(path)
        visit(sheet.cssRules, path)
      } catch {
        incomplete = true
      }
    }
    collect(el.style, null)
    const winners = new Map()
    const probe = doc.createElement('style')
    try {
      for (const [prop, items] of candidates) {
        const pool = items.some((x) => x.important) ? items.filter((x) => x.important) : items
        let best = pool.at(-1)
        if (best.rule && pool.length > 1) {
          if (!probe.isConnected) doc.head.append(probe)
          const key = '--' + clientId + '-' + prop
          try {
            for (const [i, item] of pool.entries()) {
              probe.sheet.insertRule(
                item.rule.raw + '{' + key + ':' + i + '}',
                probe.sheet.cssRules.length
              )
            }
            const index = view.getComputedStyle(el).getPropertyValue(key).trim()
            best = pool[index] || best
            best.uncertain = !index || pool.some((x) => x.rule.layer)
          } catch {
            best.uncertain = true
          }
        }
        winners.set(prop, best)
        if (!best.uncertain) best.rule?.wins.push(prop)
      }
    } finally {
      probe.remove()
    }
    return { rules, winners, candidates, incomplete, tokens, sheetPaths }
  }
  function matchingRules(el) {
    return scanStyles(el).rules.map(({ selector, media, path, wins }) => ({
      selector,
      media,
      path,
      wins
    }))
  }

  function origin(item, prop) {
    if (!item)
      return ['font-size', 'font-weight', 'color'].includes(prop)
        ? tr('继承/默认', 'Inherited/default')
        : tr('默认', 'Default')
    if (item.uncertain) return tr('候选', 'Candidate')
    if (/\b(var|v-bind)\(/.test(item.location?.value || item.value)) return tr('变量', 'Variable')
    if (!item.rule) return tr('行内', 'Inline')
    if (
      /\\[:[]/.test(item.rule.raw) ||
      /^\.(?:rounded|p[xytrbl]?|m[xytrbl]?|gap|bg|text|font)-/.test(item.rule.raw)
    )
      return tr('工具类', 'Utility')
    if (item.rule.layer) return tr('层', 'Layer')
    return item.rule.media ? tr('断点', 'Media') : 'CSS'
  }

  function showTrace(prop, open = false) {
    if (!trace) return
    activeProp = prop
    const { winners, candidates, stampCount, incomplete } = trace
    const winner = winners.get(prop)
    const possible = scope === 'auto' && !winner && prop !== 'text' && trace.possibleRule
    const count = scope === 'auto' && (winner?.rule?.count || possible?.count)
    const shared = scope === 'global' || (scope !== 'instance' && (stampCount > 1 || count > 1))
    traceBox.classList.toggle('shared', shared)
    impact.textContent = [
      ALL_CONTROLS.find((c) => c.prop === prop)?.label || tr('文案', 'Text'),
      stampCount ? tr('同源元素 ', 'Same source ') + stampCount : tr('范围未知', 'Scope unknown'),
      count
        ? (possible
            ? tr('候选规则匹配 ', 'Possible rule matches ')
            : tr('规则匹配 ', 'Rule matches ')) + count
        : '',
      scope === 'global'
        ? tr('跨页面共享', 'Shared across pages')
        : shared
          ? tr('可能联动', 'Shared')
          : ''
    ]
      .filter(Boolean)
      .join(' · ')
    const source = baselineDesc.sourceFile
    const lines = [
      source ? source + (baselineDesc.sourceLine ? ':' + baselineDesc.sourceLine : '') : '',
      tr(
        '当前文档内的估算，其他页面可能复用。',
        'Estimates for this document. Other pages may reuse this source.'
      )
    ]
    for (const item of candidates.get(prop) || []) {
      const { rule, value, important, location } = item
      const file = location
        ? location.path + ':' + location.line
        : rule?.path?.split('?')[0].split('/').slice(-3).join('/')
      lines.push(
        (item === winner ? (item.uncertain ? '≈ ' : '✓ ') : '· ') +
          [
            file,
            rule?.media,
            rule?.raw || 'style',
            prop + ': ' + (location?.value || value) + (important ? ' !important' : '')
          ]
            .filter(Boolean)
            .join('  ')
      )
    }
    if (!winner) lines.push(tr('无可定位的直接声明', 'No direct declaration found'))
    if (possible)
      lines.push(
        tr('新增属性可能写入 ', 'Possible insertion into ') +
          possible.raw +
          '  ' +
          possible.location.path +
          ':' +
          possible.location.line
      )
    if (incomplete)
      lines.push(
        tr('部分样式规则不可读或未解析', 'Some style rules are inaccessible or unsupported')
      )
    sourcesBox.textContent = lines.filter(Boolean).join('\n')
    for (const btn of tuneBody.querySelectorAll('[data-origin]')) {
      const key = btn.dataset.origin
      btn.title = btn.textContent = origin(winners.get(key), key)
      btn.setAttribute('aria-pressed', String(prop === key))
    }
    if (open) traceBox.open = true
    updateScope()
  }

  async function refreshTrace(el) {
    const current = (trace = scanStyles(el))
    const doc = el.ownerDocument
    const stamp = el.getAttribute('data-uitune-src')
    const counts = new Map()
    function count(selector) {
      if (!counts.has(selector)) counts.set(selector, doc.querySelectorAll(selector).length)
      return counts.get(selector)
    }
    current.stampCount = stamp ? count('[data-uitune-src="' + CSS.escape(stamp) + '"]') : 0
    // A property absent from CSS can still be inserted into a shared rule.
    // Confirm the selector in source first. Generated utility sheets are not
    // insertion targets even when the browser sees a matching class.
    const insertions = []
    if (!el.hasAttribute('style')) {
      const tokens = new Set(Array.from(el.classList, (name) => '.' + CSS.escape(name)))
      if (el.id) tokens.add('#' + CSS.escape(el.id))
      for (const rule of current.rules) {
        if (!/\.(css|vue)(?:[?#]|$)/i.test(rule.path) || rule.selector.includes(',')) continue
        if (!tokens.has(rule.selector.split(/[\s>+~]/).at(-1))) continue
        insertions.push({ prop: '', rule })
      }
    }
    const lookups = []
    for (const [prop, items] of current.candidates) {
      for (const item of items) {
        if (!item.rule) continue
        const rule = item.rule
        if (current.winners.get(prop) === item) rule.count = count(rule.raw)
        if (/\.(vue|css|svelte)(?:[?#]|$)/i.test(rule.path)) lookups.push(item)
      }
    }
    lookups.push(...insertions)
    showTrace(activeProp)
    if (!bridgeToken || demoMode || !lookups.length) return
    try {
      const rules = lookups
        .slice(0, 24)
        .map(({ prop, rule: { path, selector, media } }) => ({ prop, path, selector, media }))
      const res = await fetch(bridgeBase + '/style-sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': bridgeToken },
        body: JSON.stringify({ rules })
      })
      const rows = await res.json()
      if (trace !== current || !Array.isArray(rows)) return
      rows.forEach((row, i) => {
        const item = lookups[i]
        item.location = row
        if (row && !item.prop) {
          const rule = item.rule
          rule.count = count(rule.raw)
          if (!current.possibleRule || rule.count > current.possibleRule.count)
            current.possibleRule = { ...rule, location: row }
        }
      })
      showTrace(activeProp)
    } catch {}
  }

  function revertDomPreview() {
    clearPreview()
    const target = rebindSelectedElIfReplaced()
    if (!target) return
    if (baselineText !== null && stagedText !== undefined) {
      target.textContent = baselineText
    }
    stagedTweaks.clear()
    stagedText = undefined
    paintSelection(target, true)
  }

  closeBtn.addEventListener('click', () => {
    if (autoCommitTimer) {
      clearTimeout(autoCommitTimer)
      autoCommitTimer = null
      if (scope !== 'global' && autoHmr && (stagedTweaks.size > 0 || stagedText !== undefined)) {
        void commitPatch({ auto: true })
      }
    }
    if (scope === 'global') revertDomPreview()
    clearPreview()
    panelEl.classList.remove('open')
    selectedEl = null
    selectedHint = null
    hideBoxModel()
    setPickMode(false)
  })

  async function performReset({ fromRemote = false } = {}) {
    const target = rebindSelectedElIfReplaced()
    if (!target) return
    if (autoCommitTimer) {
      clearTimeout(autoCommitTimer)
      autoCommitTimer = null
    }
    cancelVerification()
    const owner = initialOriginDesc
    await writes
    if (owner !== initialOriginDesc) return
    cancelVerification()
    const hadStaged = stagedTweaks.size > 0 || stagedText !== undefined
    const resetElement = {
      ...(initialOriginDesc || baselineDesc || describe(target)),
      lastSyncedPath
    }

    if (demoMode) {
      const origin = demoOrigins.get(target)
      if (origin) {
        if (origin.inlineStyle) target.setAttribute('style', origin.inlineStyle)
        else target.removeAttribute('style')
        if (origin.text !== null) target.textContent = origin.text
      } else {
        if (baselineInlineStyle) target.setAttribute('style', baselineInlineStyle)
        else target.removeAttribute('style')
        if (baselineText !== null) target.textContent = baselineText
      }
      stagedTweaks.clear()
      stagedText = undefined
      if (typeof cfg.onDemoReset === 'function') {
        cfg.onDemoReset({ element: origin?.desc || resetElement })
      }
      renderInspector(target, false)
      showStatus(tr('✓ 已重置参数', '✓ Parameters reset'))
      return
    }

    revertDomPreview()

    if (!fromRemote && bridgeToken && (scope === 'auto' || appliedOpIds.length)) {
      try {
        renderHmrToggleState(true)
        for (const path of clonedPaths) followCopies(path)
        const res = await fetch(bridgeBase + '/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': bridgeToken },
          body: JSON.stringify({
            clientId,
            opIds: appliedOpIds.length > 0 ? [...appliedOpIds] : undefined,
            element: resetElement
          })
        })
        const data = await res.json().catch(() => ({}))
        renderHmrToggleState(false)
        if (owner !== initialOriginDesc) return
        if (data.conflicts?.length) {
          showStatus(tr('源码已变化，无法安全重置', 'Source changed. Reset canceled.'), true)
          return
        }
        if (res.ok && data.reset) {
          appliedTweaks.clear()
          appliedText = undefined
          appliedOpIds = []
          lastSyncedPath = ''
          setTimeout(() => {
            const cur = rebindSelectedElIfReplaced()
            if (
              cur &&
              owner === initialOriginDesc &&
              !stagedTweaks.size &&
              stagedText === undefined
            ) {
              renderInspector(cur, false)
              showStatus(tr('✓ 已重置参数并热更回写', '✓ Parameters reset via HMR'))
              broadcastSelection()
            }
          }, 260)
          return
        }
      } catch {
        renderHmrToggleState(false)
      }
    }

    syncState = 'idle'
    if (selectedHint) delete selectedHint.instance
    renderInspector(target, true)
    broadcastSelection()
    if (hadStaged) {
      showStatus(tr('✓ 已重置未同步的修改', '✓ Unsynced tweaks reset'))
    } else if (fromRemote) {
      showStatus(tr('✓ 已重置参数', '✓ Parameters reset'))
    } else {
      showStatus(tr('当前已是初始参数', 'Already at original parameters'))
    }
  }

  resetBtn.addEventListener('click', () => {
    void performReset({ fromRemote: false })
  })

  function formatColorDisplay(raw) {
    const s = String(raw || '').trim()
    if (!s) return '#000000'
    const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
    if (!m) return s.startsWith('#') ? s.toUpperCase() : s
    if (m[4] !== undefined && Number(m[4]) === 0) return tr('透明', 'Transparent')
    if (m[4] !== undefined && Number(m[4]) < 1) return s
    return (
      '#' +
      [m[1], m[2], m[3]]
        .map((n) =>
          Math.max(0, Math.min(255, Number(n)))
            .toString(16)
            .padStart(2, '0')
        )
        .join('')
        .toUpperCase()
    )
  }

  function toHexForPicker(raw) {
    const m = String(raw || '').match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (m) {
      return (
        '#' +
        [m[1], m[2], m[3]]
          .map((n) =>
            Math.max(0, Math.min(255, Number(n)))
              .toString(16)
              .padStart(2, '0')
          )
          .join('')
      )
    }
    if (/^#[0-9a-f]{6}$/i.test(String(raw || '').trim())) return String(raw).trim()
    return '#1d1d1f'
  }

  const LENGTH_PROPS = new Set([
    'padding',
    'margin',
    'border-radius',
    'gap',
    'font-size',
    'width',
    'height',
    'line-height',
    'letter-spacing'
  ])

  function normalizeCssInput(val, prop) {
    const v = String(val ?? '').trim()
    if (!v) return ''
    if (v === tr('透明', 'Transparent')) return 'transparent'
    if (!LENGTH_PROPS.has(prop)) return v
    return v
      .split(/\s+/)
      .map((tok) => (/^-?\d+(?:\.\d+)?$/.test(tok) ? `${tok}px` : tok))
      .join(' ')
  }

  function isValidLiveCssInput(val, prop) {
    const v = String(val || '').trim()
    if (!v) return false
    if (prop === 'color' || prop === 'background-color') {
      return (
        /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ||
        /^rgba?\([^)]+\)$/i.test(v) ||
        v === 'transparent'
      )
    }
    if (prop === 'font-weight') {
      return /^(?:[1-9]00|normal|bold|medium|semibold)$/i.test(v)
    }
    return /^(?:auto|normal|0|-?\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw)?)(?:\s+(?:auto|normal|0|-?\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw)?)){0,3}$/i.test(
      v
    )
  }

  function stepCssValue(raw, delta, prop) {
    if (prop === 'font-weight') {
      const cur = parseInt(raw, 10) || 400
      return String(Math.max(100, Math.min(900, Math.round((cur + delta * 100) / 100) * 100)))
    }
    const parts = String(raw || '')
      .trim()
      .split(/\s+/)
    if (!parts.length) return `${Math.max(0, delta)}px`
    const updated = parts.map((p) => {
      const m = p.match(/^(-?\d+(?:\.\d+)?)(px|rem|em|%)?$/)
      if (!m) return null
      const unit = m[2] || 'px'
      const rawNext = Number(m[1]) + delta
      const clamped = prop === 'margin' ? rawNext : Math.max(0, rawNext)
      return `${Math.round(clamped * 100) / 100}${unit}`
    })
    if (updated.some((u) => u === null)) return null
    return updated.join(' ')
  }

  const SECTIONS = [
    {
      title: tr('间距与圆角', 'Spacing & Corners'),
      hint: tr('按住标签 ↔ 左右滑调', 'Drag label ↔ to scrub'),
      controls: [
        {
          prop: 'padding',
          label: tr('内边距', 'Padding'),
          key: 'padding',
          scrub: true,
          wide: true,
          presets: ['6px 12px', '8px 16px', '12px 20px', '16px 28px']
        },
        {
          prop: 'border-radius',
          label: tr('圆角', 'Radius'),
          key: 'borderRadius',
          scrub: true,
          wide: true,
          presets: ['0px', '6px', '8px', '12px', '16px', '9999px']
        },
        { prop: 'margin', label: tr('外边距', 'Margin'), key: 'margin', scrub: true },
        { prop: 'gap', label: tr('元素间距', 'Gap'), key: 'gap', scrub: true }
      ]
    },
    {
      title: tr('文字排版', 'Typography'),
      controls: [
        { prop: 'font-size', label: tr('字号', 'Font Size'), key: 'fontSize', scrub: true },
        { prop: 'font-weight', label: tr('字重', 'Weight'), key: 'fontWeight', scrub: true }
      ]
    },
    {
      title: tr('色彩与填充', 'Color & Fill'),
      controls: [
        { prop: 'color', label: tr('文字色', 'Text Color'), key: 'color', color: true },
        {
          prop: 'background-color',
          label: tr('背景色', 'Background'),
          key: 'backgroundColor',
          color: true
        }
      ]
    }
  ]

  const ALL_CONTROLS = SECTIONS.flatMap((s) => s.controls)
  const inputRefs = new Map()
  const chipGroupRefs = new Map()
  const swatchRefs = new Map()

  function updateActiveChipHighlight(prop, value) {
    const chips = chipGroupRefs.get(prop)
    if (!chips) return
    const norm = String(value || '').trim()
    for (const btn of chips) {
      btn.classList.toggle('on', btn.getAttribute('data-preset') === norm)
    }
  }

  function scheduleAutoCommit(delayMs = 220) {
    if (!autoHmr || scope === 'global') return
    if (demoMode) {
      if (typeof cfg.onDemoApply === 'function' && baselineDesc) {
        const res = cfg.onDemoApply({
          element: { ...baselineDesc, cssRules: matchingRules(selectedEl) },
          tweaks: [...stagedTweaks.values()],
          nextText: stagedText
        })
        if (res?.message) showStatus(res.message)
      }
      return
    }
    if (isScrubbing) return
    if (autoCommitTimer) clearTimeout(autoCommitTimer)
    autoCommitTimer = setTimeout(() => {
      autoCommitTimer = null
      void commitPatch({ auto: true })
    }, delayMs)
  }

  function flushVisualOverlayAndBroadcast() {
    if (scrubRafId) {
      cancelAnimationFrame(scrubRafId)
      scrubRafId = 0
    }
    const target = rebindSelectedElIfReplaced()
    if (!target) return
    paintSelection(target, true)
    if (activeTab === 'inspect') renderInspectTab(target)
    broadcastSelection()
  }

  function applyLiveTweak(prop, value, syncInput = true, triggerAuto = true, delayMs = 220) {
    const target = rebindSelectedElIfReplaced()
    if (!target || !baselineDesc) return
    if (activeProp !== prop) showTrace(prop)
    const clean = normalizeCssInput(value, prop)
    if (!clean || !CSS.supports(prop, clean)) return
    if (scope !== 'auto') {
      if (scope === 'global' && stagedTweaks.size && !stagedTweaks.has(prop)) {
        showStatus(tr('每次只修改一个变量。', 'Confirm one variable at a time.'), true)
        return
      }
      if (!scopePlan) scopePlan = planFor(target, trace, prop)
      if (!scopePlan) {
        showStatus(scopeHint.textContent, true)
        return
      }
      if (scope === 'instance') selectedHint.instance = scopePlan.selector
    }
    if (!demoMode && syncState !== 'preview') startDraft()
    const ctrl = ALL_CONTROLS.find((c) => c.prop === prop)
    const before = ctrl ? baselineDesc.styles[ctrl.key] || '' : ''
    previewStyle(target).setProperty(prop, clean, 'important')
    stagedTweaks.set(prop, { prop, before, after: clean })
    if (scope === 'global') updateScope()
    if (syncInput && inputRefs.has(prop)) {
      inputRefs.get(prop).value = ctrl?.color ? formatColorDisplay(clean) : clean
    }
    if (ctrl?.color && swatchRefs.has(prop)) {
      swatchRefs.get(prop).style.background = clean === 'transparent' ? 'transparent' : clean
    }
    updateActiveChipHighlight(prop, clean)
    if (isScrubbing) {
      if (!scrubRafId) {
        scrubRafId = requestAnimationFrame(() => {
          scrubRafId = 0
          const cur = rebindSelectedElIfReplaced()
          if (!cur) return
          paintSelection(cur, true)
          if (activeTab === 'inspect') renderInspectTab(cur)
          broadcastSelection()
        })
      }
    } else {
      flushVisualOverlayAndBroadcast()
    }
    if (demoMode && autoHmr) {
      scheduleAutoCommit(0)
    } else if (triggerAuto) {
      scheduleAutoCommit(delayMs)
    }
  }

  function cancelVerification() {
    clearTimeout(verifyTimer)
    verifyTimer = null
  }
  function startDraft() {
    cancelVerification()
    syncState = 'preview'
    clearStatus()
  }

  // Canonicalize fixed values independently: a more specific !important
  // rule can defeat even the preview. Relative values need the target context.
  function captureValues(target, tweaks) {
    const doc = target.ownerDocument
    const probe = doc.createElement('span')
    const cs = doc.defaultView.getComputedStyle(target)
    try {
      return tweaks.map(({ prop, after }) => {
        if (
          /^-?[\d.]+(?:px)?(?:\s+-?[\d.]+(?:px)?)*$/i.test(after) ||
          (/color$/.test(prop) && !/var\(|currentcolor|inherit/i.test(after)) ||
          (prop === 'font-weight' && /^(normal|bold)$/.test(after))
        ) {
          if (!probe.isConnected) doc.head.append(probe)
          probe.style.cssText = 'all:initial!important;display:none!important'
          probe.style.setProperty(prop, after, 'important')
          return [prop, doc.defaultView.getComputedStyle(probe).getPropertyValue(prop) || after]
        }
        const overridden = target.style.getPropertyPriority(prop) === 'important'
        const value = !overridden && target === previewNode ? cs.getPropertyValue(prop) : after
        return [prop, value || after]
      })
    } finally {
      probe.remove()
    }
  }

  function verifyPage(owner) {
    cancelVerification()
    const path = lastSyncedPath.split('/').slice(-2).join('/')
    clearPreview()
    syncState = 'checking'
    showStatus(tr('已写入，校验中', 'Saved, verifying') + ' · ' + path)
    statusEl.classList.add('pending')
    broadcastSelection()
    let consecutive = 0
    const start = performance.now()
    function check() {
      if (
        owner !== initialOriginDesc ||
        !selectedEl ||
        stagedTweaks.size ||
        stagedText !== undefined
      )
        return
      const el = rebindSelectedElIfReplaced()
      const differences = []
      if (!el) differences.push(tr('元素不可用', 'Element unavailable'))
      else {
        const doc = el.ownerDocument
        const cs = doc.defaultView.getComputedStyle(el)
        if (expectedTarget?.selector) {
          const matches = doc.querySelectorAll(expectedTarget.selector)
          if (matches.length !== 1 || matches[0] !== el)
            differences.push(tr('实例匹配已改变', 'Instance match changed'))
        }
        if (expectedTarget?.name) {
          const value = doc.defaultView
            .getComputedStyle(doc.documentElement)
            .getPropertyValue(expectedTarget.name)
            .trim()
          if (value.toLowerCase() !== expectedTarget.after.toLowerCase())
            differences.push(expectedTarget.name + ' ' + expectedTarget.after + ' ≠ ' + value)
        }
        for (const [prop, expected] of expectedStyles) {
          const actual = cs.getPropertyValue(prop)
          if (actual !== expected) differences.push(prop + ' ' + expected + ' ≠ ' + actual)
        }
        if (expectedText !== undefined && el.textContent.trim() !== expectedText.trim())
          differences.push(tr('文案不一致', 'Text mismatch'))
      }
      consecutive = differences.length ? 0 : consecutive + 1
      if (consecutive < 2 && performance.now() - start < (scope === 'global' ? 5000 : 2200)) {
        verifyTimer = setTimeout(check, 75)
        return
      }
      verifyTimer = null
      const ok = consecutive >= 2
      syncState = ok ? 'synced' : 'unverified'
      if (el) {
        baselineDesc = describe(el)
        paintSelection(el, true)
        void refreshTrace(el)
        if (activeTab === 'inspect') renderInspectTab(el)
      }
      if (ok) showStatus(tr('✓ 页面已生效', '✓ Verified') + ' · ' + path)
      else
        showStatus(
          [tr('已写入，页面未确认', 'Saved, not verified'), path, ...differences].join(' · '),
          true
        )
      broadcastSelection(syncState)
      if (ok) {
        expectedStyles.clear()
        expectedTarget = null
        expectedText = undefined
      }
    }
    verifyTimer = setTimeout(check, 50)
  }

  // Queue writes so an older response cannot consume a newer draft.
  const savedText = new WeakMap()
  let writes = Promise.resolve()
  function commitPatch(options = {}) {
    const owner = initialOriginDesc
    if (scope === 'global' && !options.confirm && !options.snapshot) return
    if (autoCommitTimer) {
      clearTimeout(autoCommitTimer)
      autoCommitTimer = null
    }
    writes = writes.then(() => sendPatch(options, owner))
    return writes
  }
  async function sendPatch({ auto = false, snapshot = null }, owner) {
    if (!snapshot && owner !== initialOriginDesc) return
    const targetDesc = snapshot
      ? { ...snapshot.element, text: savedText.get(owner) ?? owner.text }
      : baselineDesc
    const tweaksList = snapshot ? snapshot.tweaks : [...stagedTweaks.values()]
    const textNext = snapshot ? snapshot.nextText : stagedText

    if (!targetDesc) return
    if (!tweaksList.length && textNext === undefined) {
      if (!auto) {
        if (lastSyncedPath) {
          if (syncState === 'unverified') {
            verifyPage(owner)
          }
        } else {
          showStatus(tr('请先滑动或输入需要调整的参数', 'Scrub or tweak a parameter first'), true)
        }
      }
      return
    }

    if (demoMode && typeof cfg.onDemoApply === 'function') {
      const target = rebindSelectedElIfReplaced()
      const res = cfg.onDemoApply({
        element: targetDesc,
        tweaks: tweaksList,
        nextText: textNext
      })
      if (target) {
        baselineInlineStyle = target.getAttribute('style') || ''
        baselineDesc = describe(target)
      }
      stagedTweaks.clear()
      stagedText = undefined
      showStatus(
        res?.message || tr('✓ 已按最小 Diff 更新示例源码', '✓ Minimal 1-line diff applied')
      )
      return
    }

    try {
      const target = snapshot ? null : rebindSelectedElIfReplaced()
      const mode = snapshot?.scope || scope
      const plan = snapshot?.plan || scopePlan
      if (!snapshot && (mode === 'instance' || mode === 'global')) {
        const fresh = target && planFor(target, scanStyles(target), tweaksList[0]?.prop)
        if (!plan || !fresh || JSON.stringify(plan) !== JSON.stringify(fresh)) {
          syncState = 'rejected'
          showStatus(
            tr('修改目标已变化，请重新选取。', 'Edit target changed. Reselect the element.'),
            true
          )
          return
        }
      }
      const values = target ? captureValues(target, tweaksList) : []
      // Hand the original text back to the framework before its update arrives.
      if (
        target &&
        textNext !== undefined &&
        baselineText !== null &&
        target.textContent === textNext
      )
        target.textContent = baselineText
      renderHmrToggleState(true)
      if (mode === 'global' || mode === 'instance') followCopies(plan.path)
      const res = await fetch(bridgeBase + '/quick-patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': bridgeToken },
        body: JSON.stringify({
          clientId,
          scope: mode,
          target: mode === 'global' ? { ...plan, confirmed: true } : plan,
          element:
            !snapshot && selectedEl && tweaksList.length
              ? { ...targetDesc, cssRules: matchingRules(selectedEl) }
              : targetDesc,
          tweaks: tweaksList,
          ...(textNext !== undefined ? { nextText: textNext } : {})
        })
      })
      const data = await res.json().catch(() => ({}))
      renderHmrToggleState(false)
      if (res.ok && data.ok && textNext !== undefined) savedText.set(owner, textNext.trim())
      if (snapshot || owner !== initialOriginDesc) return

      if (!res.ok || !data.ok) {
        syncState = 'rejected'
        broadcastSelection()
        showStatus(
          data.error ||
            tr('未匹配到可直写的静态样式规则', 'Could not locate unique static style target'),
          true
        )
        return
      }

      expectedTarget =
        mode === 'instance' ? plan : mode === 'global' ? { ...plan, after: data.diff.after } : null
      for (const [prop, value] of values) expectedStyles.set(prop, value)
      if (textNext !== undefined) expectedText = textNext
      const writtenPaths =
        Array.isArray(data.paths) && data.paths.length ? data.paths : [data.path].filter(Boolean)
      lastSyncedPath = writtenPaths.join(', ')
      if (Array.isArray(data.opIds) && data.opIds.length) {
        appliedOpIds.push(...data.opIds)
      }
      for (const t of tweaksList) {
        const prev = appliedTweaks.get(t.prop)
        appliedTweaks.set(t.prop, {
          prop: t.prop,
          before: prev ? prev.before : t.before,
          after: t.after
        })
      }
      for (const t of tweaksList) {
        const pending = stagedTweaks.get(t.prop)
        if (pending === t) stagedTweaks.delete(t.prop)
        else if (pending) pending.before = t.after
      }
      if (textNext !== undefined) {
        appliedText = textNext
        baselineText = textNext
        baselineDesc.text = textNext.trim()
        if (stagedText === textNext) stagedText = undefined
      }
      if (stagedTweaks.size || stagedText !== undefined) {
        broadcastSelection()
        return
      }
      scopePlan = null
      verifyPage(owner)
    } catch (err) {
      renderHmrToggleState(false)
      if (!snapshot && owner === initialOriginDesc) {
        showStatus(err instanceof Error ? err.message : 'Write failed', true)
      }
    }
  }

  function renderInspectTab(el) {
    const d = describe(el)
    const rows = [
      [tr('所属组件', 'Component'), d.component || '—'],
      [
        tr('源码定位', 'Source'),
        d.sourceFile ? `${d.sourceFile}${d.sourceLine ? ':' + d.sourceLine : ''}` : '—'
      ],
      [tr('渲染尺寸', 'Box Size'), `${d.bounds.width} × ${d.bounds.height} px`],
      [tr('布局模式', 'Display'), d.styles.display],
      [
        tr('字体信息', 'Font'),
        `${d.styles.fontFamily} · ${d.styles.fontSize} / ${d.styles.lineHeight}`
      ],
      [tr('盒模型间距', 'Padding / Margin'), `${d.styles.padding} · ${d.styles.margin}`],
      [tr('样式类名', 'Classes'), d.className || '—'],
      [tr('文本节点', 'Text'), d.text ? JSON.stringify(d.text) : '—']
    ]
    inspectBody.innerHTML = ''
    for (const [k, v] of rows) {
      const div = document.createElement('div')
      div.className = 'ut-kv'
      const s1 = document.createElement('span')
      s1.textContent = k
      const s2 = document.createElement('span')
      s2.textContent = v
      div.append(s1, s2)
      inspectBody.appendChild(div)
    }
  }

  function renderInspector(el, keepOrigin = false) {
    scopePlan = null
    baselineDesc = describe(el)
    if (demoMode && !demoOrigins.has(el)) {
      demoOrigins.set(el, {
        inlineStyle: el.getAttribute('style') || '',
        text: baselineDesc.text ? el.textContent : null,
        desc: JSON.parse(JSON.stringify(baselineDesc))
      })
    }
    if (!keepOrigin) {
      cancelVerification()
      syncState = 'idle'
      activeProp = 'border-radius'
      clonedPaths.clear()
      scope = 'auto'
      if (selectedHint) delete selectedHint.instance
      renderHmrToggleState()
      expectedStyles.clear()
      expectedTarget = null
      expectedText = undefined
      initialOriginDesc = JSON.parse(JSON.stringify(baselineDesc))
      appliedTweaks.clear()
      appliedText = undefined
      appliedOpIds = []
      lastSyncedPath = ''
    }
    baselineInlineStyle = el.getAttribute('style') || ''
    baselineText = baselineDesc.text ? el.textContent : null
    stagedTweaks.clear()
    stagedText = undefined
    inputRefs.clear()
    chipGroupRefs.clear()
    swatchRefs.clear()
    if (!keepOrigin) clearStatus()

    const comp = baselineDesc.component ? `${baselineDesc.component} · ` : ''
    titleEl.textContent = `${comp}<${baselineDesc.tag}>`

    tuneBody.innerHTML = ''

    // Group 0: Editable Text Content (only shown when element has direct text!)
    if (baselineDesc.text) {
      const grp = document.createElement('div')
      grp.className = 'ut-group'
      const wf = document.createElement('div')
      wf.className = 'ut-field wide'
      const lbl = document.createElement('div')
      lbl.className = 'ut-lbl'
      lbl.textContent = tr('文案内容', 'Text Content')
      const inp = document.createElement('input')
      inp.type = 'text'
      inp.className = 'prose-inp'
      inp.addEventListener('focus', () => showTrace('text'))
      inp.value = baselineDesc.text
      inp.addEventListener('input', () => {
        const cur = rebindSelectedElIfReplaced()
        if (!cur) return
        if (!demoMode && syncState !== 'preview') startDraft()
        cur.textContent = inp.value
        stagedText = inp.value
        paintSelection(cur, true)
        broadcastSelection()
        scheduleAutoCommit(360)
      })
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation()
        if (e.key === 'Enter') void commitPatch({ auto: false })
      })
      wf.append(lbl, inp)
      grp.appendChild(wf)
      tuneBody.appendChild(grp)
    }

    for (const sec of SECTIONS) {
      const grp = document.createElement('div')
      grp.className = 'ut-group'
      const hdr = document.createElement('div')
      hdr.className = 'ut-group-hdr'
      hdr.innerHTML = `<span>${sec.title}</span>${sec.hint ? `<span class="ut-group-hint">${sec.hint}</span>` : ''}`
      grp.appendChild(hdr)

      const grid = document.createElement('div')
      grid.className = 'ut-grid'

      for (const ctrl of sec.controls) {
        const wf = document.createElement('div')
        wf.className = ctrl.wide ? 'ut-field wide' : 'ut-field'
        const lbl = document.createElement('div')
        lbl.className = 'ut-lbl' + (ctrl.scrub ? ' scrub' : '')
        lbl.innerHTML = `<span>${ctrl.label}</span>${ctrl.scrub ? '<span class="ut-scrub-hint">↔</span>' : ''}`

        const row = document.createElement('div')
        row.className = 'ut-inp-row'
        const inp = document.createElement('input')
        inp.type = 'text'
        inp.setAttribute('data-prop', ctrl.prop)
        const rawInitial = baselineDesc.styles[ctrl.key] || ''
        inp.value = ctrl.color ? formatColorDisplay(rawInitial) : rawInitial
        inputRefs.set(ctrl.prop, inp)
        const originBtn = document.createElement('button')
        originBtn.className = 'ut-origin'
        originBtn.dataset.origin = ctrl.prop
        originBtn.title = tr('查看样式来源', 'Show style source')
        originBtn.addEventListener('pointerdown', (e) => e.stopPropagation())
        originBtn.addEventListener('click', () => showTrace(ctrl.prop, true))
        lbl.append(originBtn)
        inp.addEventListener('focus', () => showTrace(ctrl.prop))

        // Figma / Xcode SwiftUI horizontal drag scrubbing on label
        if (ctrl.scrub) {
          lbl.addEventListener('pointerdown', (pe) => {
            pe.preventDefault()
            isScrubbing = true
            const startX = pe.clientX
            const startVal = inp.value || '0px'
            lbl.setPointerCapture(pe.pointerId)
            const onMove = (me) => {
              const rawSteps = Math.round(
                (me.clientX - startX) / (ctrl.prop === 'font-weight' ? 14 : 3)
              )
              const mult = me.shiftKey && ctrl.prop !== 'font-weight' ? 4 : 1
              const next = stepCssValue(startVal, rawSteps * mult, ctrl.prop)
              if (next) {
                inp.value = next
                applyLiveTweak(ctrl.prop, next, false, false)
              }
            }
            const onUp = () => {
              lbl.removeEventListener('pointermove', onMove)
              lbl.removeEventListener('pointerup', onUp)
              isScrubbing = false
              flushVisualOverlayAndBroadcast()
              if (stagedTweaks.has(ctrl.prop)) scheduleAutoCommit(90)
            }
            lbl.addEventListener('pointermove', onMove)
            lbl.addEventListener('pointerup', onUp)
          })
        }

        if (ctrl.color) {
          const well = document.createElement('label')
          well.className = 'ut-color-well'
          const isTrans = /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/i.test(rawInitial)
          well.style.background = isTrans
            ? 'repeating-conic-gradient(#e5e5ea 0% 25%, #ffffff 0% 50%) 50% / 8px 8px'
            : rawInitial || '#ffffff'
          const sw = document.createElement('input')
          sw.type = 'color'
          sw.value = toHexForPicker(rawInitial)
          sw.addEventListener('input', () => {
            const hex = sw.value.toUpperCase()
            inp.value = hex
            well.style.background = hex
            applyLiveTweak(ctrl.prop, hex, false, true)
          })
          well.appendChild(sw)
          swatchRefs.set(ctrl.prop, well)
          row.appendChild(well)
        }

        // Live keystroke-by-keystroke preview (accepts bare numbers like `32` -> `32px`!) + debounced Auto-HMR!
        inp.addEventListener('input', () => {
          const v = inp.value.trim()
          if (isValidLiveCssInput(v, ctrl.prop)) {
            applyLiveTweak(ctrl.prop, v, false, true, 260)
          }
        })
        inp.addEventListener('change', () => {
          if (isValidLiveCssInput(inp.value, ctrl.prop)) {
            // Input already staged this edit. Blurring to click Reset must not
            // resubmit it or change the panel height under the pointer.
            if (!ctrl.color) inp.value = normalizeCssInput(inp.value, ctrl.prop)
            if (stagedTweaks.has(ctrl.prop)) scheduleAutoCommit(80)
          }
        })
        inp.addEventListener('keydown', (ke) => {
          ke.stopPropagation()
          if (ke.key === 'Enter') {
            if (isValidLiveCssInput(inp.value, ctrl.prop)) {
              applyLiveTweak(ctrl.prop, inp.value, true, false)
            }
            void commitPatch({ auto: false })
          } else if (ke.key === 'ArrowUp' || ke.key === 'ArrowDown') {
            const dir = ke.key === 'ArrowUp' ? 1 : -1
            const mult = ke.shiftKey && ctrl.prop !== 'font-weight' ? 4 : 1
            const next = stepCssValue(inp.value, dir * mult, ctrl.prop)
            if (next) {
              ke.preventDefault()
              inp.value = next
              applyLiveTweak(ctrl.prop, next, false, true)
            }
          }
        })

        row.appendChild(inp)
        wf.append(lbl, row)

        if (ctrl.presets) {
          const chips = document.createElement('div')
          chips.className = 'ut-chips'
          const btns = []
          for (const p of ctrl.presets) {
            const chip = document.createElement('button')
            chip.className = 'ut-chip'
            chip.setAttribute('data-preset', p)
            chip.textContent = p === '9999px' ? 'Full' : p.replace(/px/g, '')
            if (rawInitial === p || (p === '9999px' && parseFloat(rawInitial) >= 999)) {
              chip.classList.add('on')
            }
            chip.addEventListener('click', () => applyLiveTweak(ctrl.prop, p, true, true, 80))
            chips.appendChild(chip)
            btns.push(chip)
          }
          chipGroupRefs.set(ctrl.prop, btns)
          wf.appendChild(chips)
        }

        grid.appendChild(wf)
      }

      grp.appendChild(grid)
      tuneBody.appendChild(grp)
    }

    if (activeTab === 'inspect') renderInspectTab(el)
    void refreshTrace(el)
    panelEl.classList.add('open')
    paintSelection(el, true)
    broadcastSelection()
  }

  function selectElement(el) {
    if (
      !el ||
      isOverlayEl(el) ||
      (el === selectedEl && !demoMode && (stagedTweaks.size || stagedText !== undefined))
    )
      return
    // Flush any unsaved Auto-HMR edits on the previous element instead of discarding them!
    if (selectedEl && selectedEl !== el && (stagedTweaks.size > 0 || stagedText !== undefined)) {
      if (autoHmr && demoMode) {
        stagedTweaks.clear()
        stagedText = undefined
      } else if (
        scope !== 'global' &&
        autoHmr &&
        !demoMode &&
        baselineDesc &&
        (scope !== 'instance' ||
          (selectedEl.isConnected && instanceSelector(selectedEl) === scopePlan?.selector))
      ) {
        const snap = {
          scope,
          plan: scopePlan,
          element: { ...baselineDesc, cssRules: matchingRules(selectedEl) },
          tweaks: [...stagedTweaks.values()],
          nextText: stagedText
        }
        stagedTweaks.clear()
        stagedText = undefined
        void commitPatch({ auto: true, snapshot: snap })
      } else {
        revertDomPreview()
      }
    }
    cancelVerification()
    clearPreview()
    selectedEl = el
    const stamped = el.closest?.('[data-uitune-src]')
    selectedHint = {
      frame: el.ownerDocument === document ? null : el.ownerDocument.defaultView?.frameElement,
      srcAttr: stamped ? stamped.getAttribute('data-uitune-src') || '' : '',
      id: el.id || '',
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().slice(0, 60)
    }
    hoverBox.style.display = 'none'
    autoPositionHudFor(el)
    renderInspector(el, false)
  }

  // Handle sync notifications from OTHER windows/devices without wiping local unsaved drafts!
  function onRemoteMessage(msg) {
    if (!msg) return
    if (msg.clientId && msg.clientId === clientId) return
    if (msg.type === 'reset') {
      if (!selectedEl || stagedTweaks.size > 0 || stagedText !== undefined) return
      appliedTweaks.clear()
      appliedText = undefined
      appliedOpIds = []
      lastSyncedPath = ''
      setTimeout(() => {
        const cur = rebindSelectedElIfReplaced()
        if (cur && stagedTweaks.size === 0 && stagedText === undefined) {
          clearPreview()
          renderInspector(cur, false)
          showStatus(tr('✓ 已同步远端重置', '✓ Synced remote reset'))
        }
      }, 280)
    } else if (msg.type === 'applied') {
      // Never clear or overwrite an active unsaved draft in this window when another tab commits!
      if (!selectedEl || stagedTweaks.size > 0 || stagedText !== undefined) return
      setTimeout(() => {
        const cur = rebindSelectedElIfReplaced()
        if (cur && stagedTweaks.size === 0 && stagedText === undefined) {
          void refreshTrace(cur)
          baselineDesc = describe(cur)
          paintSelection(cur, true)
        }
      }, 340)
    }
  }

  applyBtn.addEventListener('click', () => {
    // Normalize & flush any edited input values first so clicking Confirm right after typing `32` works immediately!
    for (const [prop, inp] of inputRefs.entries()) {
      const ctrl = ALL_CONTROLS.find((c) => c.prop === prop)
      if (!ctrl || !baselineDesc) continue
      const norm = normalizeCssInput(inp.value, prop)
      const baseDisp = ctrl.color
        ? formatColorDisplay(baselineDesc.styles[ctrl.key] || '')
        : baselineDesc.styles[ctrl.key] || ''
      if (
        norm &&
        norm !== baseDisp &&
        stagedTweaks.has(prop) &&
        isValidLiveCssInput(inp.value, prop)
      ) {
        applyLiveTweak(prop, norm, true, false)
      } else if (norm && isValidLiveCssInput(inp.value, prop) && !ctrl.color) {
        inp.value = norm
      }
    }
    void commitPatch({ auto: false, confirm: true })
  })

  // ==========================================================================
  // Pointer, Touch & Keyboard Listeners
  // ==========================================================================
  // Component galleries render examples in same-origin frames. Bind each
  // document once and leave cross-origin or independently instrumented frames alone.
  const boundDocs = new WeakSet()
  function bindPicker(doc) {
    if (!doc?.defaultView || boundDocs.has(doc)) return
    boundDocs.add(doc)
    const canPick = (e) =>
      (mode === 'pick' || e.altKey) &&
      (doc === document ||
        (!doc.defaultView.__uituneActive && e.target?.closest?.('[data-uitune-src]')))
    doc.addEventListener(
      'pointermove',
      (e) => {
        if (!canPick(e)) {
          if (hoverBox.style.display !== 'none') hoverBox.style.display = 'none'
          return
        }
        if (isOverlayEvent(e)) {
          if (hoverBox.style.display !== 'none') hoverBox.style.display = 'none'
          return
        }
        const target = e.target?.nodeType === 1 ? e.target : null
        hoveredEl = target
        paintHover(target)
      },
      true
    )

    function interceptPickPointerDown(e) {
      if (!canPick(e)) return
      if (typeof e.button === 'number' && e.button !== 0) return
      if (isOverlayEvent(e)) return
      e.preventDefault()
      e.stopPropagation()
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation()
    }

    doc.addEventListener('pointerdown', interceptPickPointerDown, true)
    doc.addEventListener('mousedown', interceptPickPointerDown, true)

    doc.addEventListener(
      'click',
      (e) => {
        if (!canPick(e)) return
        if (isOverlayEvent(e)) return
        const target = e.target?.nodeType === 1 ? e.target : null
        if (!target) return
        e.preventDefault()
        e.stopPropagation()
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation()
        selectElement(target)
      },
      true
    )

    doc.defaultView.addEventListener(
      'scroll',
      () => {
        const cur = rebindSelectedElIfReplaced()
        if (cur) paintSelection(cur, true)
        if (hoveredEl && mode === 'pick') paintHover(hoveredEl)
      },
      true
    )
  }
  bindPicker(document)
  if (!demoMode) {
    for (const frame of document.querySelectorAll('iframe')) bindPicker(frame.contentDocument)
    document.addEventListener(
      'load',
      (e) => {
        if (e.target?.localName === 'iframe') bindPicker(e.target.contentDocument)
      },
      true
    )
  }
  let resizeTimer
  window.addEventListener('resize', () => {
    const cur = rebindSelectedElIfReplaced()
    if (cur) paintSelection(cur, true)
    clearTimeout(resizeTimer)
    if (cur)
      resizeTimer = setTimeout(() => {
        if (cur === selectedEl && cur.isConnected) void refreshTrace(cur)
      }, 150)
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (mode === 'pick') setPickMode(false)
      else if (panelEl.classList.contains('open')) {
        if (scope === 'global') revertDomPreview()
        clearPreview()
        panelEl.classList.remove('open')
        selectedEl = null
        selectedHint = null
        hideBoxModel()
      }
    }
  })

  // Expose programmatic selection helper for Live Playground & E2E tests
  window.__uituneSelect = selectElement
  connectWs()
})()
