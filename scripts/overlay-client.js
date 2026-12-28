// uitune Universal Runtime Probe & Shadow-DOM Direct-Manipulation HUD
// Works identically inside Web (localhost), Desktop Clients (Electron / Tauri / WebView),
// Real Mobile Devices (touch bottom-sheet + 60fps WebSocket sync), and the Live Playground.
;(() => {
  if (window.__uituneActive) return
  window.__uituneActive = true

  const cfg = window.__UITUNE__ || {}
  const bridgeBase = (cfg.bridgeUrl || '').replace(/\/+$/, '')
  const bridgeToken = cfg.token || ''
  const panelUrl = cfg.panelUrl || cfg.studioUrl || ''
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
  let activeTab = 'tune' // 'tune' | 'inspect'
  let selectedEl = null
  let hoveredEl = null
  let baselineDesc = null
  let baselineInlineStyle = ''
  let baselineText = null
  const stagedTweaks = new Map() // prop -> { prop, before, after }
  let stagedText = undefined

  // ==========================================================================
  // Box-Model Visual Overlay (Selection Outline + Padding Mint + Margin Amber + Badge)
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
    border: '1.5px dashed #10b981',
    borderRadius: '3px',
    background: 'rgba(16,185,129,0.04)'
  })
  const selectBox = mkLayer({ border: '2px solid #8b5cf6', borderRadius: '3px' })
  const padBoxes = [0, 1, 2, 3].map(() => mkLayer({ background: 'rgba(16, 185, 129, 0.22)' }))
  const marBoxes = [0, 1, 2, 3].map(() => mkLayer({ background: 'rgba(249, 115, 22, 0.18)' }))
  const tagBadge = mkLayer({
    background: '#7c3aed',
    color: '#ffffff',
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    fontSize: '11px',
    fontWeight: '600',
    padding: '2px 7px',
    borderRadius: '5px',
    whiteSpace: 'nowrap',
    boxShadow: '0 4px 12px rgba(0,0,0,0.22)'
  })
  document.documentElement.appendChild(overlayRoot)

  function isOverlayEl(el) {
    if (!(el instanceof Element)) return true
    return Boolean(el.closest('[data-uitune-overlay="1"]') || el.closest('[data-fl-overlay="1"]'))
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

  function paintHover(el) {
    if (!el || !el.isConnected) {
      hoverBox.style.display = 'none'
      return
    }
    const r = el.getBoundingClientRect()
    setRect(hoverBox, r.left, r.top, r.width, r.height)
  }

  function paintSelection(el, showGuides = true) {
    if (!el || !el.isConnected) {
      hideBoxModel()
      return
    }
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) {
      hideBoxModel()
      return
    }
    setRect(selectBox, r.left, r.top, r.width, r.height)

    const comp = componentOf(el)
    const label = `${comp ? comp + ' · ' : ''}<${el.tagName.toLowerCase()}> · ${Math.round(r.width)} × ${Math.round(r.height)}`
    tagBadge.textContent = label
    tagBadge.style.display = 'block'
    const badgeTop = r.top >= 26 ? r.top - 24 : r.bottom + 6
    tagBadge.style.left = Math.max(6, Math.min(window.innerWidth - 200, r.left)) + 'px'
    tagBadge.style.top = badgeTop + 'px'

    if (!showGuides) {
      for (const b of padBoxes) b.style.display = 'none'
      for (const b of marBoxes) b.style.display = 'none'
      return
    }

    const cs = getComputedStyle(el)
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
        /(?:https?:\/\/[^/\s)]+\/|file:\/\/\/?)([^?()\s:]+\.(?:tsx|jsx|ts|js|vue))(?:\?[^:)\s]*)?:(\d+)/i
      )
      if (m) {
        return { file: decodeURIComponent(m[1]), line: Number(m[2]) || 0 }
      }
    }
    return null
  }

  function sourceOf(el) {
    // 1. Deterministic `data-uitune-src="src/Card.tsx:17"` attribute from `uitune/vite`
    const stampedEl = el.closest?.('[data-uitune-src]')
    if (stampedEl) {
      const raw = stampedEl.getAttribute('data-uitune-src') || ''
      const idx = raw.lastIndexOf(':')
      if (idx > 0) {
        return { file: raw.slice(0, idx), line: Number(raw.slice(idx + 1)) || 0 }
      }
      if (raw) return { file: raw, line: 0 }
    }

    // 2. React 19 `_debugStack` / React 18 `_debugSource` / Vue 3 `__file`
    for (let cur = el; cur; cur = cur.parentElement) {
      const fk = Object.keys(cur).find((k) => k.startsWith('__reactFiber$'))
      if (fk) {
        let f = cur[fk]
        while (f) {
          const dbg = f._debugSource || f._debugOwner?._debugSource
          if (dbg && typeof dbg.fileName === 'string' && dbg.fileName) {
            return { file: dbg.fileName, line: Number(dbg.lineNumber) || 0 }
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
          return { file: comp.type.__file, line: 0 }
        }
        comp = comp.parent
      }
    }
    return { file: '', line: 0 }
  }

  function cleanClassName(el) {
    const raw = typeof el.className === 'string' ? el.className : el.getAttribute('class') || ''
    return raw.trim().replace(/\s+/g, ' ')
  }

  function describe(el) {
    const r = el.getBoundingClientRect()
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
      text: directText,
      component: componentOf(el),
      sourceFile: src.file || '',
      sourceLine: src.line || 0,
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
  // Real-Time WebSocket Sync (`/__uitune_ws`) for Mobile <-> Mac Remote Panel
  // ==========================================================================
  let ws = null
  function connectWs() {
    if (demoMode || !bridgeToken) return
    try {
      const base = bridgeBase ? new URL(bridgeBase) : new URL(window.location.origin)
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
    const payload = {
      type: 'selection',
      deviceKind: deviceKind(),
      route: location.pathname + location.search,
      element: baselineDesc,
      tweaks: [...stagedTweaks.values()],
      ...(stagedText !== undefined ? { nextText: stagedText } : {}),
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
  // Shadow-DOM Direct-Manipulation HUD (Scrubbing + Presets + Inspect + Mobile Sheet)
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
    * { box-sizing: border-box; }
    .ut-root {
      position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 12px; color: #f3f4f6; user-select: none;
      display: flex; flex-direction: column; align-items: flex-end;
    }
    .ut-pill {
      display: inline-flex; align-items: center; gap: 6px;
      background: rgba(15, 17, 23, 0.93); backdrop-filter: blur(16px);
      border: 1px solid rgba(255,255,255,0.14); border-radius: 999px;
      padding: 6px 11px; box-shadow: 0 12px 32px rgba(0,0,0,0.36);
    }
    .ut-dot {
      width: 8px; height: 8px; border-radius: 50%; background: #10b981;
      box-shadow: 0 0 9px rgba(16,185,129,0.8);
    }
    .ut-brand { font-weight: 700; letter-spacing: -0.02em; color: #fff; font-size: 12.5px; padding-right: 2px; }
    button {
      all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
      gap: 4px; border-radius: 999px; padding: 4px 10px; font-size: 11.5px; font-weight: 500;
      color: #d1d5db; background: rgba(255,255,255,0.07); transition: all 0.14s ease;
    }
    button:hover { background: rgba(255,255,255,0.15); color: #fff; }
    button.active { background: #7c3aed; color: #fff; box-shadow: 0 0 12px rgba(124,58,237,0.45); }
    button.primary {
      background: #10b981; color: #022c22; font-weight: 600; border-radius: 8px; padding: 6.5px 11px;
    }
    button.primary:hover { background: #34d399; }
    button.ai {
      background: rgba(124, 58, 237, 0.24); border: 1px solid rgba(167,139,250,0.35);
      color: #e9d5ff; border-radius: 8px; padding: 6px 11px;
    }
    button.ai:hover { background: rgba(124, 58, 237, 0.42); color: #fff; }
    .ut-panel {
      width: 318px; margin-bottom: 10px;
      background: rgba(15, 17, 23, 0.96); backdrop-filter: blur(20px);
      border: 1px solid rgba(255,255,255,0.14); border-radius: 15px;
      padding: 12px; box-shadow: 0 22px 54px rgba(0,0,0,0.5);
      display: none; flex-direction: column; gap: 9px;
      max-height: calc(100vh - 84px); overflow-y: auto;
    }
    .ut-panel.open { display: flex; }
    .ut-head {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 6px;
      cursor: grab; padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.08);
    }
    .ut-title { font-weight: 600; font-size: 12.5px; color: #fff; word-break: break-all; }
    .ut-sub {
      font-size: 10.5px; color: #9ca3af; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      margin-top: 2px; word-break: break-all;
    }
    .ut-nav-btns { display: flex; align-items: center; gap: 3px; flex-shrink: 0; }
    .ut-icon-btn { border-radius: 6px; padding: 3px 6px; font-size: 11.5px; background: rgba(255,255,255,0.06); }
    .ut-tabs {
      display: grid; grid-template-columns: 1fr 1fr; gap: 4px;
      background: rgba(255,255,255,0.05); padding: 3px; border-radius: 8px;
    }
    .ut-tab { border-radius: 6px; padding: 4px 0; font-size: 11px; background: transparent; color: #9ca3af; }
    .ut-tab.on { background: rgba(255,255,255,0.12); color: #fff; font-weight: 600; }
    .ut-legend {
      display: flex; align-items: center; gap: 10px; font-size: 10.5px; color: #9ca3af;
    }
    .ut-leg-swatch { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; }
    .ut-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    .ut-field { display: flex; flex-direction: column; gap: 3px; }
    .ut-field.wide { grid-column: span 2; }
    .ut-lbl {
      display: flex; align-items: center; justify-content: space-between;
      font-size: 10.5px; color: #9ca3af; font-weight: 500;
    }
    .ut-lbl.scrub { cursor: ew-resize; color: #cbd5e1; }
    .ut-lbl.scrub:hover { color: #a78bfa; }
    .ut-scrub-hint { font-size: 9.5px; opacity: 0.6; }
    .ut-inp-row { display: flex; align-items: center; gap: 5px; }
    input[type="text"] {
      all: unset; box-sizing: border-box; width: 100%;
      background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.11);
      border-radius: 6px; padding: 4.5px 7px; font-size: 11.5px; color: #f9fafb;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    input[type="text"]:focus { border-color: #8b5cf6; background: rgba(255,255,255,0.11); }
    input[type="color"] {
      appearance: none; -webkit-appearance: none; border: 1px solid rgba(255,255,255,0.22);
      width: 24px; height: 24px; border-radius: 6px; padding: 0; background: transparent; cursor: pointer; flex-shrink: 0;
    }
    .ut-chips { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 2px; }
    .ut-chip {
      border-radius: 5px; padding: 2px 6px; font-size: 10px;
      background: rgba(255,255,255,0.05); color: #9ca3af;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .ut-chip:hover { background: rgba(139,92,246,0.28); color: #fff; }
    .ut-inspect-list {
      display: flex; flex-direction: column; gap: 5px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
    }
    .ut-kv {
      display: flex; justify-content: space-between; gap: 8px;
      padding: 4px 6px; border-radius: 6px; background: rgba(255,255,255,0.04);
    }
    .ut-kv span:first-child { color: #9ca3af; flex-shrink: 0; }
    .ut-kv span:last-child { color: #e5e7eb; text-align: right; word-break: break-all; }
    .ut-status {
      font-size: 11px; color: #a7f3d0; background: rgba(16,185,129,0.13);
      border: 1px solid rgba(16,185,129,0.28); border-radius: 8px; padding: 6px 8px;
      display: none; line-height: 1.35;
    }
    .ut-status.warn { color: #fde68a; background: rgba(245,158,11,0.14); border-color: rgba(245,158,11,0.3); }
    .ut-status.show { display: block; }
    .ut-actions { display: flex; align-items: center; gap: 6px; }
    .ut-actions button { flex: 1; white-space: nowrap; }
    @media (max-width: 639px) {
      .ut-root { left: 8px; right: 8px; bottom: 8px; align-items: stretch; }
      .ut-panel { width: 100%; max-height: 52vh; }
      .ut-pill { justify-content: space-between; }
    }
  `

  const rootWrap = document.createElement('div')
  rootWrap.className = 'ut-root'
  rootWrap.innerHTML = `
    <div class="ut-panel" id="utPanel">
      <div class="ut-head" id="utDragHead">
        <div>
          <div class="ut-title" id="utTitle">&lt;element&gt;</div>
          <div class="ut-sub" id="utSub"></div>
        </div>
        <div class="ut-nav-btns">
          <button class="ut-icon-btn" id="utParentBtn" title="${tr('选中父元素', 'Select parent')}">↑</button>
          <button class="ut-icon-btn" id="utChildBtn" title="${tr('选中子元素', 'Select child')}">↓</button>
          <button class="ut-icon-btn" id="utCloseBtn" title="Close (Esc)">✕</button>
        </div>
      </div>
      <div class="ut-tabs">
        <button class="ut-tab on" id="utTabTune">${tr('实时调参 Tune', 'Tune Styles')}</button>
        <button class="ut-tab" id="utTabInspect">${tr('内容检视 Inspect', 'Inspect DOM')}</button>
      </div>
      <div class="ut-legend" id="utLegend">
        <span><i class="ut-leg-swatch" style="background:rgba(16,185,129,0.65)"></i>Padding</span>
        <span><i class="ut-leg-swatch" style="background:rgba(249,115,22,0.65)"></i>Margin</span>
        <span style="margin-left:auto;font-size:10px;opacity:0.75">${tr('↔ 按住标签左右滑调值', '↔ Drag labels to scrub')}</span>
      </div>
      <div class="ut-grid" id="utTuneBody"></div>
      <div class="ut-inspect-list" id="utInspectBody" style="display:none"></div>
      <div class="ut-status" id="utStatus"></div>
      <div class="ut-actions">
        <button class="primary" id="utApplyBtn">${tr('写回最小 Diff', 'Apply Diff')}</button>
        <button class="ai" id="utCopyAiBtn">${tr('复制给 AI', 'Copy for AI')}</button>
        <button id="utResetBtn" style="flex:0;border-radius:8px;padding:6px 9px" title="${tr('还原修改', 'Reset tweaks')}">↺</button>
      </div>
    </div>
    <div class="ut-pill">
      <span style="display:inline-flex;align-items:center;gap:6px">
        <span class="ut-dot"></span>
        <span class="ut-brand">uitune</span>
      </span>
      <span style="display:inline-flex;align-items:center;gap:5px">
        <button id="utPickBtn" title="${tr('或按住 Alt/Option 点击任意元素', 'Or hold Alt/Option + Click any element')}">
          ${tr('点选', 'Pick')}
        </button>
        ${panelUrl ? `<button id="utPanelBtn" title="${tr('打开跨端遥控面板 & 手机扫码', 'Open Remote Panel & Mobile QR')}">${tr('多端遥控 ↗', 'Remote ↗')}</button>` : ''}
      </span>
    </div>
  `
  shadow.append(styleEl, rootWrap)

  const panelEl = shadow.getElementById('utPanel')
  const dragHead = shadow.getElementById('utDragHead')
  const titleEl = shadow.getElementById('utTitle')
  const subEl = shadow.getElementById('utSub')
  const tuneBody = shadow.getElementById('utTuneBody')
  const inspectBody = shadow.getElementById('utInspectBody')
  const legendEl = shadow.getElementById('utLegend')
  const tabTuneBtn = shadow.getElementById('utTabTune')
  const tabInspectBtn = shadow.getElementById('utTabInspect')
  const statusEl = shadow.getElementById('utStatus')
  const pickBtn = shadow.getElementById('utPickBtn')
  const parentBtn = shadow.getElementById('utParentBtn')
  const childBtn = shadow.getElementById('utChildBtn')
  const closeBtn = shadow.getElementById('utCloseBtn')
  const applyBtn = shadow.getElementById('utApplyBtn')
  const copyAiBtn = shadow.getElementById('utCopyAiBtn')
  const resetBtn = shadow.getElementById('utResetBtn')
  const remoteBtn = shadow.getElementById('utPanelBtn')

  // Draggable HUD positioning on desktop
  let dragOffset = { x: 0, y: 0 }
  dragHead.addEventListener('pointerdown', (e) => {
    if (isMobileDevice() || e.target.closest('button')) return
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

  function showStatus(msg, warn = false) {
    statusEl.textContent = msg
    statusEl.className = 'ut-status show' + (warn ? ' warn' : '')
  }

  function clearStatus() {
    statusEl.className = 'ut-status'
    statusEl.textContent = ''
  }

  function switchTab(next) {
    activeTab = next
    tabTuneBtn.classList.toggle('on', next === 'tune')
    tabInspectBtn.classList.toggle('on', next === 'inspect')
    tuneBody.style.display = next === 'tune' ? 'grid' : 'none'
    legendEl.style.display = next === 'tune' ? 'flex' : 'none'
    inspectBody.style.display = next === 'inspect' ? 'flex' : 'none'
    if (next === 'inspect' && selectedEl) renderInspectTab(selectedEl)
  }

  tabTuneBtn.addEventListener('click', () => switchTab('tune'))
  tabInspectBtn.addEventListener('click', () => switchTab('inspect'))

  function setPickMode(nextPick) {
    mode = nextPick ? 'pick' : 'interact'
    pickBtn.classList.toggle('active', mode === 'pick')
    pickBtn.textContent = mode === 'pick' ? tr('选取中…', 'Picking…') : tr('点选', 'Pick')
    if (mode !== 'pick') hoverBox.style.display = 'none'
  }

  pickBtn.addEventListener('click', () => setPickMode(mode !== 'pick'))
  if (remoteBtn && panelUrl) {
    remoteBtn.addEventListener('click', () => window.open(panelUrl, '_blank'))
  }

  function revertDomPreview() {
    if (!selectedEl) return
    if (baselineInlineStyle) selectedEl.setAttribute('style', baselineInlineStyle)
    else selectedEl.removeAttribute('style')
    if (baselineText !== null && stagedText !== undefined) {
      selectedEl.textContent = baselineText
    }
    stagedTweaks.clear()
    stagedText = undefined
    paintSelection(selectedEl, true)
  }

  parentBtn.addEventListener('click', () => {
    if (selectedEl?.parentElement && selectedEl.parentElement !== document.documentElement) {
      selectElement(selectedEl.parentElement)
    }
  })

  childBtn.addEventListener('click', () => {
    if (!selectedEl) return
    const child = [...selectedEl.children].find((c) => !isOverlayEl(c))
    if (child) selectElement(child)
  })

  closeBtn.addEventListener('click', () => {
    panelEl.classList.remove('open')
    selectedEl = null
    hideBoxModel()
    setPickMode(false)
  })

  resetBtn.addEventListener('click', () => {
    if (!selectedEl) return
    revertDomPreview()
    renderInspector(selectedEl)
    clearStatus()
    broadcastSelection()
  })

  function toHex(rgb) {
    const m = String(rgb || '').match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (!m) return '#111827'
    return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')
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

  const CONTROLS = [
    {
      prop: 'padding',
      label: tr('内边距 Padding', 'Padding'),
      key: 'padding',
      scrub: true,
      presets: ['6px 12px', '10px 16px', '12px 24px', '16px 32px']
    },
    {
      prop: 'border-radius',
      label: tr('圆角 Radius', 'Radius'),
      key: 'borderRadius',
      scrub: true,
      presets: ['0px', '8px', '12px', '16px', '9999px']
    },
    { prop: 'margin', label: tr('外边距 Margin', 'Margin'), key: 'margin', scrub: true },
    { prop: 'gap', label: tr('间距 Gap', 'Gap'), key: 'gap', scrub: true },
    { prop: 'font-size', label: tr('字号 Font Size', 'Font Size'), key: 'fontSize', scrub: true },
    { prop: 'font-weight', label: tr('字重 Weight', 'Weight'), key: 'fontWeight', scrub: true },
    { prop: 'color', label: tr('文字颜色 Text', 'Text Color'), key: 'color', color: true },
    {
      prop: 'background-color',
      label: tr('背景填充 Fill', 'Background'),
      key: 'backgroundColor',
      color: true
    }
  ]

  const inputRefs = new Map()

  function applyLiveTweak(prop, value, syncInput = true) {
    if (!selectedEl || !baselineDesc) return
    const clean = String(value || '').trim()
    if (!clean) return
    const ctrl = CONTROLS.find((c) => c.prop === prop)
    const before = ctrl ? baselineDesc.styles[ctrl.key] || '' : ''
    selectedEl.style.setProperty(prop, clean, 'important')
    stagedTweaks.set(prop, { prop, before, after: clean })
    if (syncInput && inputRefs.has(prop)) {
      inputRefs.get(prop).value = clean
    }
    paintSelection(selectedEl, true)
    if (activeTab === 'inspect') renderInspectTab(selectedEl)
    broadcastSelection()
  }

  function renderInspectTab(el) {
    const d = describe(el)
    const rows = [
      [tr('组件 Component', 'Component'), d.component || '—'],
      [
        tr('源码位置 Source', 'Source'),
        d.sourceFile ? `${d.sourceFile}${d.sourceLine ? ':' + d.sourceLine : ''}` : '—'
      ],
      [tr('尺寸 Box Size', 'Box Size'), `${d.bounds.width} × ${d.bounds.height} px`],
      ['Display', d.styles.display],
      [
        tr('字体 Font', 'Font'),
        `${d.styles.fontFamily} · ${d.styles.fontSize} / ${d.styles.lineHeight}`
      ],
      ['Padding / Margin', `${d.styles.padding} · ${d.styles.margin}`],
      ['Classes', d.className || '—'],
      [tr('文本 Text', 'Text'), d.text ? JSON.stringify(d.text) : '—']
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

  function renderInspector(el) {
    baselineDesc = describe(el)
    baselineInlineStyle = el.getAttribute('style') || ''
    baselineText = baselineDesc.text ? el.textContent : null
    stagedTweaks.clear()
    stagedText = undefined
    inputRefs.clear()
    clearStatus()

    const comp = baselineDesc.component ? `${baselineDesc.component} · ` : ''
    titleEl.textContent = `${comp}<${baselineDesc.tag}>`
    const loc = baselineDesc.sourceFile
      ? `${baselineDesc.sourceFile.split('/').slice(-2).join('/')}${baselineDesc.sourceLine ? ':' + baselineDesc.sourceLine : ''}`
      : baselineDesc.className
        ? '.' + baselineDesc.className.split(' ').slice(0, 3).join('.')
        : `${baselineDesc.bounds.width} × ${baselineDesc.bounds.height} px`
    subEl.textContent = loc

    tuneBody.innerHTML = ''

    if (baselineDesc.text) {
      const wf = document.createElement('div')
      wf.className = 'ut-field wide'
      const lbl = document.createElement('div')
      lbl.className = 'ut-lbl'
      lbl.textContent = tr('文本内容 Text', 'Text Content')
      const inp = document.createElement('input')
      inp.type = 'text'
      inp.value = baselineDesc.text
      inp.addEventListener('input', () => {
        if (!selectedEl) return
        selectedEl.textContent = inp.value
        stagedText = inp.value
        paintSelection(selectedEl, true)
        broadcastSelection()
      })
      inp.addEventListener('keydown', (e) => e.stopPropagation())
      wf.append(lbl, inp)
      tuneBody.appendChild(wf)
    }

    for (const ctrl of CONTROLS) {
      const wf = document.createElement('div')
      wf.className = ctrl.color || ctrl.presets ? 'ut-field wide' : 'ut-field'
      const lbl = document.createElement('div')
      lbl.className = 'ut-lbl' + (ctrl.scrub ? ' scrub' : '')
      lbl.innerHTML = `<span>${ctrl.label}</span>${ctrl.scrub ? '<span class="ut-scrub-hint">↔</span>' : ''}`

      const row = document.createElement('div')
      row.className = 'ut-inp-row'
      const inp = document.createElement('input')
      inp.type = 'text'
      inp.setAttribute('data-prop', ctrl.prop)
      inp.value = baselineDesc.styles[ctrl.key] || ''
      inputRefs.set(ctrl.prop, inp)

      // Figma-style horizontal drag scrubbing on label!
      if (ctrl.scrub) {
        lbl.addEventListener('pointerdown', (pe) => {
          pe.preventDefault()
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
              applyLiveTweak(ctrl.prop, next, false)
            }
          }
          const onUp = () => {
            lbl.removeEventListener('pointermove', onMove)
            lbl.removeEventListener('pointerup', onUp)
          }
          lbl.addEventListener('pointermove', onMove)
          lbl.addEventListener('pointerup', onUp)
        })
      }

      if (ctrl.color) {
        const sw = document.createElement('input')
        sw.type = 'color'
        sw.value = toHex(inp.value)
        sw.addEventListener('input', () => {
          inp.value = sw.value
          applyLiveTweak(ctrl.prop, sw.value, false)
        })
        row.appendChild(sw)
      }

      inp.addEventListener('change', () => applyLiveTweak(ctrl.prop, inp.value, false))
      inp.addEventListener('keydown', (ke) => {
        ke.stopPropagation()
        if (ke.key === 'Enter') {
          applyLiveTweak(ctrl.prop, inp.value, false)
        } else if (ke.key === 'ArrowUp' || ke.key === 'ArrowDown') {
          const dir = ke.key === 'ArrowUp' ? 1 : -1
          const mult = ke.shiftKey && ctrl.prop !== 'font-weight' ? 4 : 1
          const next = stepCssValue(inp.value, dir * mult, ctrl.prop)
          if (next) {
            ke.preventDefault()
            inp.value = next
            applyLiveTweak(ctrl.prop, next, false)
          }
        }
      })

      row.appendChild(inp)
      wf.append(lbl, row)

      if (ctrl.presets) {
        const chips = document.createElement('div')
        chips.className = 'ut-chips'
        for (const p of ctrl.presets) {
          const chip = document.createElement('button')
          chip.className = 'ut-chip'
          chip.textContent = p === '9999px' ? 'Full' : p.replace(/px/g, '')
          chip.addEventListener('click', () => applyLiveTweak(ctrl.prop, p, true))
          chips.appendChild(chip)
        }
        wf.appendChild(chips)
      }

      tuneBody.appendChild(wf)
    }

    if (activeTab === 'inspect') renderInspectTab(el)
    panelEl.classList.add('open')
    paintSelection(el, true)
    broadcastSelection()
  }

  function selectElement(el) {
    if (!el || isOverlayEl(el)) return
    if (selectedEl && selectedEl !== el && (stagedTweaks.size > 0 || stagedText !== undefined)) {
      revertDomPreview()
    }
    selectedEl = el
    setPickMode(false)
    renderInspector(el)
  }

  // Handle remote commands from Mac Remote Panel (`/__uitune/panel`)
  function onRemoteMessage(msg) {
    if (!msg) return
    if (msg.type === 'remoteSetPick') {
      setPickMode(Boolean(msg.pick))
    } else if (msg.type === 'remoteTraverse' && selectedEl) {
      if (
        msg.dir === 'parent' &&
        selectedEl.parentElement &&
        selectedEl.parentElement !== document.documentElement
      ) {
        selectElement(selectedEl.parentElement)
      } else if (msg.dir === 'child') {
        const child = [...selectedEl.children].find((c) => !isOverlayEl(c))
        if (child) selectElement(child)
      }
    } else if (msg.type === 'remotePreview' && selectedEl && baselineDesc) {
      if (typeof msg.nextText === 'string') {
        selectedEl.textContent = msg.nextText
        stagedText = msg.nextText
      }
      if (Array.isArray(msg.tweaks)) {
        for (const t of msg.tweaks) {
          selectedEl.style.setProperty(t.prop, t.after, 'important')
          stagedTweaks.set(t.prop, t)
          if (inputRefs.has(t.prop)) inputRefs.get(t.prop).value = t.after
        }
      }
      paintSelection(selectedEl, true)
    } else if (msg.type === 'remoteReset' && selectedEl) {
      revertDomPreview()
      renderInspector(selectedEl)
    } else if (msg.type === 'applied' && selectedEl) {
      baselineInlineStyle = selectedEl.getAttribute('style') || ''
      stagedTweaks.clear()
      stagedText = undefined
      showStatus(tr(`✓ 已同步写回 ${msg.path}`, `✓ Minimal diff written to ${msg.path}`))
    }
  }

  applyBtn.addEventListener('click', async () => {
    if (!selectedEl || !baselineDesc) return
    if (!stagedTweaks.size && stagedText === undefined) {
      showStatus(tr('请先拖动或修改任意样式参数', 'Scrub or tweak a parameter first'), true)
      return
    }
    if (demoMode && typeof cfg.onDemoApply === 'function') {
      const res = cfg.onDemoApply({
        element: baselineDesc,
        tweaks: [...stagedTweaks.values()],
        nextText: stagedText
      })
      baselineInlineStyle = selectedEl.getAttribute('style') || ''
      baselineDesc = describe(selectedEl)
      stagedTweaks.clear()
      stagedText = undefined
      showStatus(
        res?.message || tr('✓ 已按最小 Diff 更新示例源码', '✓ Minimal 1-line diff applied')
      )
      return
    }
    try {
      const res = await fetch(bridgeBase + '/quick-patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': bridgeToken },
        body: JSON.stringify({
          element: baselineDesc,
          tweaks: [...stagedTweaks.values()],
          ...(stagedText !== undefined ? { nextText: stagedText } : {})
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        showStatus(
          data.error ||
            tr(
              '动态或共享类名：请点「复制给 AI」交由 Cursor 处理',
              'Dynamic/shared class — click Copy for AI'
            ),
          true
        )
        return
      }
      if (baselineInlineStyle) selectedEl.setAttribute('style', baselineInlineStyle)
      else selectedEl.removeAttribute('style')
      stagedTweaks.clear()
      stagedText = undefined
      showStatus(tr(`✓ 已按最小 Diff 写回 ${data.path}`, `✓ Minimal diff written to ${data.path}`))
    } catch (err) {
      showStatus(err instanceof Error ? err.message : 'Write failed', true)
    }
  })

  copyAiBtn.addEventListener('click', async () => {
    if (!baselineDesc) return
    const loc = baselineDesc.sourceFile
      ? `${baselineDesc.sourceFile}${baselineDesc.sourceLine ? ':' + baselineDesc.sourceLine : ''}`
      : '(locate matching component in workspace)'
    const lines = [
      isZh
        ? '# uitune 跨端视觉调参上下文（请按最小 Diff 修改源码）'
        : '# uitune Visual Tweak Context (Apply Minimal Diff)',
      '',
      `- **${tr('源码位置', 'Source')}**: \`${loc}\``,
      ...(baselineDesc.component
        ? [`- **${tr('组件', 'Component')}**: \`${baselineDesc.component}\``]
        : []),
      `- **${tr('目标元素', 'Element')}**: \`<${baselineDesc.tag}>\`${baselineDesc.className ? ` class="${baselineDesc.className}"` : ''}`,
      `- **${tr('终端设备', 'Device')}**: \`${deviceKind()}\` (${window.innerWidth}×${window.innerHeight}) · \`${location.pathname}\``
    ]
    if (stagedText !== undefined && stagedText !== baselineDesc.text) {
      lines.push(
        '',
        `## ${tr('文案修改', 'Text Change')}`,
        `- ${JSON.stringify(baselineDesc.text)} → ${JSON.stringify(stagedText)}`
      )
    }
    if (stagedTweaks.size > 0) {
      lines.push('', `## ${tr('视觉参数调整', 'Requested Visual Tweaks')}`)
      for (const t of stagedTweaks.values()) {
        lines.push(`- **${t.prop}**: \`${t.before || 'current'}\` → \`${t.after}\``)
      }
    }
    lines.push(
      '',
      `## ${tr('最小修改约束', 'Minimal-Diff Guardrails')}`,
      isZh
        ? '- 仅修改目标元素的最小必要样式或 Tailwind 原子类，保留原有注释、格式与交互逻辑。'
        : '- Apply the smallest possible diff using existing Tailwind utilities or CSS tokens; preserve formatting and component logic.'
    )
    const promptText = lines.join('\n')
    if (demoMode && typeof cfg.onDemoCopyAi === 'function') {
      cfg.onDemoCopyAi(promptText)
    }
    try {
      await navigator.clipboard.writeText(promptText)
      showStatus(
        tr(
          '✓ 已复制！直接粘贴给 Cursor / Claude Code',
          '✓ Copied! Paste into Cursor or Claude Code'
        )
      )
    } catch {
      showStatus(tr('✓ 已生成 AI 上下文', '✓ AI context generated'))
    }
  })

  // ==========================================================================
  // Pointer, Touch & Keyboard Listeners
  // ==========================================================================
  document.addEventListener(
    'pointermove',
    (e) => {
      if (mode !== 'pick' && !e.altKey) {
        if (hoverBox.style.display !== 'none') hoverBox.style.display = 'none'
        return
      }
      const target = e.target instanceof Element && !isOverlayEl(e.target) ? e.target : null
      hoveredEl = target
      paintHover(target)
    },
    true
  )

  document.addEventListener(
    'click',
    (e) => {
      if (mode !== 'pick' && !e.altKey) return
      const target = e.target instanceof Element && !isOverlayEl(e.target) ? e.target : null
      if (!target) return
      e.preventDefault()
      e.stopPropagation()
      selectElement(target)
    },
    true
  )

  window.addEventListener(
    'scroll',
    () => {
      if (selectedEl) paintSelection(selectedEl, true)
      if (hoveredEl && mode === 'pick') paintHover(hoveredEl)
    },
    true
  )
  window.addEventListener('resize', () => {
    if (selectedEl) paintSelection(selectedEl, true)
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (mode === 'pick') setPickMode(false)
      else if (panelEl.classList.contains('open')) {
        panelEl.classList.remove('open')
        selectedEl = null
        hideBoxModel()
      }
    }
  })

  // Expose programmatic selection helper for Live Playground & E2E tests
  window.__uituneSelect = selectElement
  connectWs()
})()
