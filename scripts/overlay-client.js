// Frameleaf Browser Overlay & Shadow-DOM In-Page Floating HUD
// - Inside Studio iframe (window.parent !== window): drives Studio element picking & live CSSOM rule preview.
// - Directly on localhost dev page (window.parent === window): renders an isolated Shadow-DOM Floating HUD
//   for instant Alt+Click visual tweaking, minimal-diff writeback, and 1-click Copy for Cursor / Claude Code.
;(() => {
  if (window.__flBridgeOverlay) return
  window.__flBridgeOverlay = true

  const inIframe = window.parent !== window
  const hudCfg = !inIframe && window.__FRAMELEAF_HUD__ ? window.__FRAMELEAF_HUD__ : null
  let mode = inIframe ? 'pick' : 'interact'
  let selectedEl = null
  let hoveredEl = null
  const nodeMap = new Map()

  const hoverBox = document.createElement('div')
  const selectBox = document.createElement('div')
  for (const [el, color, dashed] of [
    [hoverBox, '#14b8a6', true],
    [selectBox, '#7c3aed', false]
  ]) {
    el.setAttribute('data-fl-overlay', '1')
    Object.assign(el.style, {
      position: 'fixed',
      pointerEvents: 'none',
      zIndex: '2147483645',
      border: (dashed ? '1.5px dashed ' : '2px solid ') + color,
      borderRadius: '3px',
      display: 'none',
      boxSizing: 'border-box'
    })
    document.documentElement.appendChild(el)
  }

  function isOverlayEl(el) {
    if (!(el instanceof Element)) return true
    return Boolean(el.closest('[data-fl-overlay="1"]'))
  }

  function paint(box, el, forceVisible = false) {
    if (!el || !el.isConnected || (!forceVisible && mode !== 'pick')) {
      box.style.display = 'none'
      return
    }
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) {
      box.style.display = 'none'
      return
    }
    Object.assign(box.style, {
      display: 'block',
      left: r.left + 'px',
      top: r.top + 'px',
      width: r.width + 'px',
      height: r.height + 'px'
    })
  }

  function componentOf(el) {
    for (let cur = el; cur; cur = cur.parentElement) {
      const fk = Object.keys(cur).find((k) => k.startsWith('__reactFiber$'))
      if (fk) {
        let f = cur[fk]
        while (f) {
          if (typeof f.type === 'function' && f.type.name) return f.type.name
          f = f.return
        }
      }
      if (cur.__vueParentComponent?.type?.__name) return cur.__vueParentComponent.type.__name
    }
    return ''
  }

  function sourceOf(el) {
    for (let cur = el; cur; cur = cur.parentElement) {
      const fk = Object.keys(cur).find((k) => k.startsWith('__reactFiber$'))
      if (fk) {
        let f = cur[fk]
        while (f) {
          const dbg = f._debugSource || f._debugOwner?._debugSource
          if (dbg && typeof dbg.fileName === 'string' && dbg.fileName) {
            return { file: dbg.fileName, line: Number(dbg.lineNumber) || 0 }
          }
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

  function describe(el) {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const src = sourceOf(el)
    const directText = [...el.childNodes].every((n) => n.nodeType === 3)
      ? (el.textContent || '').trim()
      : ''
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      className: typeof el.className === 'string' ? el.className : '',
      text: directText,
      component: componentOf(el),
      sourceFile: src.file || '',
      sourceLine: src.line || 0,
      bounds: { left: r.left, top: r.top, width: r.width, height: r.height },
      styles: {
        width: cs.width,
        height: cs.height,
        padding: cs.padding,
        margin: cs.margin,
        borderRadius: cs.borderRadius,
        backgroundColor: cs.backgroundColor,
        color: cs.color,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight,
        lineHeight: cs.lineHeight,
        letterSpacing: cs.letterSpacing,
        textAlign: cs.textAlign,
        display: cs.display,
        position: cs.position,
        flexDirection: cs.flexDirection,
        justifyContent: cs.justifyContent,
        alignItems: cs.alignItems,
        gap: cs.gap,
        opacity: cs.opacity,
        border: cs.border,
        boxShadow: cs.boxShadow,
        gridTemplateColumns: cs.gridTemplateColumns
      }
    }
  }

  function buildTree() {
    nodeMap.clear()
    const nodes = []
    let seq = 0
    const skipTags = new Set(['script', 'style', 'noscript', 'link', 'meta'])
    function walk(el, depth) {
      if (!el || depth > 8 || nodes.length >= 200) return
      const tag = el.tagName.toLowerCase()
      if (skipTags.has(tag) || el.hasAttribute('data-fl-overlay')) return
      const id = 'b' + ++seq
      nodeMap.set(id, el)
      const cls =
        typeof el.className === 'string'
          ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.')
          : ''
      const directText = [...el.childNodes].every((n) => n.nodeType === 3)
        ? (el.textContent || '').trim().slice(0, 28)
        : ''
      nodes.push({ id, tag, cls, text: directText, depth, component: componentOf(el) })
      for (const child of el.children) walk(child, depth + 1)
    }
    if (document.body) {
      for (const child of document.body.children) walk(child, 0)
    }
    return nodes
  }

  function selectedIdOf() {
    for (const [id, el] of nodeMap) if (el === selectedEl) return id
    return ''
  }

  const isLoopback = (origin) =>
    typeof origin === 'string' &&
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin)

  let parentOrigin = ''
  let blockedParent = false
  if (document.referrer) {
    try {
      const refOrigin = new URL(document.referrer).origin
      if (isLoopback(refOrigin)) parentOrigin = refOrigin
      else blockedParent = true
    } catch {
      // Ignore invalid referrer
    }
  }

  function postToParent(payload) {
    if (blockedParent || !inIframe) return
    window.parent.postMessage(payload, parentOrigin || '*')
  }

  let rules = []
  const originals = new Map()
  const fallback = document.createElement('style')

  function previewRules(next) {
    const hadRules = rules.length
    rules = next
    for (const [rule, text] of originals) rule.style.cssText = text
    originals.clear()
    fallback.remove()
    if (!rules.length && !hadRules) return
    const candidates = new Map()
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule instanceof CSSStyleRule) candidates.set(rule.selectorText, rule)
        }
      } catch {
        // Cross-origin stylesheets are not readable.
      }
    }
    for (const { selector, prop, value, important } of rules) {
      if (!/^(?:[a-z][\w-]*)?(?:[.#][a-z_-][\w-]*)+$/i.test(selector)) continue
      let rule = candidates.get(selector)
      if (!rule) {
        if (!fallback.isConnected) document.head.appendChild(fallback)
        const sheet = fallback.sheet
        if (!sheet) continue
        try {
          rule = sheet.cssRules[sheet.insertRule(selector + '{}', sheet.cssRules.length)]
        } catch {
          continue
        }
        candidates.set(selector, rule)
      }
      if (!originals.has(rule)) originals.set(rule, rule.style.cssText)
      rule.style.setProperty(prop, value, important ? 'important' : '')
    }
    sendCounts()
    if (selectedEl?.isConnected) {
      paint(selectBox, selectedEl)
      postToParent({
        flBridge: true,
        type: 'picked',
        element: describe(selectedEl),
        selectedId: selectedIdOf()
      })
    }
  }

  function sendCounts() {
    const counts = Object.create(null)
    for (const { selector } of rules) {
      try {
        counts[selector] ??= document.querySelectorAll(selector).length
      } catch {
        // Ignore invalid selector
      }
    }
    postToParent({ flBridge: true, type: 'ruleCounts', counts })
  }

  let treeTimer = null
  function sendTree() {
    if (!inIframe) return
    clearTimeout(treeTimer)
    treeTimer = setTimeout(() => {
      if (rules.length) sendCounts()
      postToParent({
        flBridge: true,
        type: 'tree',
        nodes: buildTree(),
        selectedId: selectedIdOf(),
        route: location.pathname + location.search
      })
    }, 60)
  }

  // --- Standalone Shadow-DOM In-Page Floating HUD ---
  let onHudPicked = null

  if (!inIframe && hudCfg) {
    const bridgeBase = (hudCfg.bridgeUrl || '').replace(/\/+$/, '')
    const bridgeToken = hudCfg.token || ''
    const studioUrl = hudCfg.studioUrl || ''
    const isZh = /^zh\b/i.test(navigator.language || '')
    const tr = (zh, en) => (isZh ? zh : en)

    let baselineDesc = null
    let baselineInlineStyle = ''
    let baselineText = null
    const stagedTweaks = new Map() // prop -> { prop, before, after }
    let stagedText = undefined

    function toHex(rgb) {
      const m = String(rgb || '').match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
      if (!m) return '#111827'
      return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')
    }

    async function syncMcpSelection(note = '') {
      if (!selectedEl || !bridgeToken) return
      try {
        await fetch(bridgeBase + '/selection', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Frameleaf-Token': bridgeToken
          },
          body: JSON.stringify({
            route: location.pathname + location.search,
            element: baselineDesc || describe(selectedEl),
            tweaks: [...stagedTweaks.values()],
            note
          })
        })
      } catch {
        // Ignore offline bridge
      }
    }

    const host = document.createElement('div')
    host.id = '__frameleaf_hud_host'
    host.setAttribute('data-fl-overlay', '1')
    document.documentElement.appendChild(host)
    const shadow = host.attachShadow({ mode: 'open' })

    const style = document.createElement('style')
    style.textContent = `
      :host { all: initial; }
      .fl-wrap {
        position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 12px; color: #f3f4f6; user-select: none;
      }
      .fl-pill {
        display: flex; align-items: center; gap: 6px;
        background: rgba(17, 19, 24, 0.92); backdrop-filter: blur(14px);
        border: 1px solid rgba(255,255,255,0.14); border-radius: 999px;
        padding: 6px 10px; box-shadow: 0 10px 30px rgba(0,0,0,0.32);
      }
      .fl-dot {
        width: 8px; height: 8px; border-radius: 50%; background: #10b981;
        box-shadow: 0 0 8px rgba(16,185,129,0.7);
      }
      .fl-brand { font-weight: 600; letter-spacing: -0.01em; padding-right: 2px; color: #fff; }
      button {
        all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
        gap: 4px; border-radius: 999px; padding: 4px 9px; font-size: 11.5px; font-weight: 500;
        color: #d1d5db; background: rgba(255,255,255,0.07); transition: background 0.15s, color 0.15s;
      }
      button:hover { background: rgba(255,255,255,0.15); color: #fff; }
      button.active { background: #7c3aed; color: #fff; }
      button.primary { background: #10b981; color: #042f2e; font-weight: 600; border-radius: 7px; padding: 6px 10px; }
      button.primary:hover { background: #34d399; }
      button.ai { background: rgba(124, 58, 237, 0.25); border: 1px solid rgba(167,139,250,0.35); color: #ddd6fe; border-radius: 7px; padding: 6px 10px; }
      button.ai:hover { background: rgba(124, 58, 237, 0.42); color: #fff; }
      .fl-panel {
        width: 304px; margin-bottom: 8px;
        background: rgba(17, 19, 24, 0.95); backdrop-filter: blur(18px);
        border: 1px solid rgba(255,255,255,0.14); border-radius: 14px;
        padding: 12px; box-shadow: 0 18px 48px rgba(0,0,0,0.45);
        display: none; flex-direction: column; gap: 10px;
      }
      .fl-panel.open { display: flex; }
      .fl-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
      .fl-title { font-weight: 600; font-size: 12.5px; color: #fff; word-break: break-all; }
      .fl-sub { font-size: 11px; color: #9ca3af; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin-top: 2px; word-break: break-all; }
      .fl-close { border-radius: 6px; padding: 2px 6px; font-size: 13px; background: transparent; }
      .fl-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
      .fl-field { display: flex; flex-direction: column; gap: 3px; }
      .fl-field.wide { grid-column: span 2; }
      .fl-field label { font-size: 10.5px; color: #9ca3af; font-weight: 500; }
      .fl-input-row { display: flex; align-items: center; gap: 5px; }
      input[type="text"] {
        all: unset; box-sizing: border-box; width: 100%;
        background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.11);
        border-radius: 6px; padding: 4px 7px; font-size: 11.5px; color: #f9fafb;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      input[type="text"]:focus { border-color: #8b5cf6; background: rgba(255,255,255,0.1); }
      input[type="color"] {
        appearance: none; -webkit-appearance: none; border: 1px solid rgba(255,255,255,0.2);
        width: 24px; height: 24px; border-radius: 6px; padding: 0; background: transparent; cursor: pointer; flex-shrink: 0;
      }
      .fl-actions { display: flex; align-items: center; gap: 6px; pt: 2px; flex-wrap: wrap; }
      .fl-actions button { flex: 1; white-space: nowrap; }
      .fl-status {
        font-size: 11px; color: #a7f3d0; background: rgba(16,185,129,0.12);
        border: 1px solid rgba(16,185,129,0.25); border-radius: 7px; padding: 5px 8px;
        display: none; line-height: 1.35;
      }
      .fl-status.warn { color: #fde68a; background: rgba(245,158,11,0.13); border-color: rgba(245,158,11,0.28); }
      .fl-status.show { display: block; }
      .fl-hint { font-size: 10.5px; color: #6b7280; text-align: right; }
    `

    const wrap = document.createElement('div')
    wrap.className = 'fl-wrap'
    wrap.innerHTML = `
      <div class="fl-panel" id="flPanel">
        <div class="fl-head">
          <div>
            <div class="fl-title" id="flTitle">&lt;element&gt;</div>
            <div class="fl-sub" id="flSub"></div>
          </div>
          <button class="fl-close" id="flClose" title="Close (Esc)">✕</button>
        </div>
        <div class="fl-grid" id="flFields"></div>
        <div class="fl-status" id="flStatus"></div>
        <div class="fl-actions">
          <button class="primary" id="flApply">${tr('写回源码 Diff', 'Apply Diff')}</button>
          <button class="ai" id="flCopyAi">${tr('复制给 AI', 'Copy for AI')}</button>
          <button id="flReset" style="flex:0;border-radius:7px;padding:6px 8px" title="${tr('还原预览', 'Reset preview')}">↺</button>
        </div>
      </div>
      <div class="fl-pill">
        <span class="fl-dot"></span>
        <span class="fl-brand">Frameleaf</span>
        <button id="flPickBtn" title="${tr('或按住 Alt/Option 点击任意元素', 'Or hold Alt/Option + Click any element')}">
          ${tr('点选微调', 'Pick')}
        </button>
        ${studioUrl ? `<button id="flStudioBtn">${tr('完整工作台 ↗', 'Studio ↗')}</button>` : ''}
      </div>
    `
    shadow.append(style, wrap)

    const panelEl = shadow.getElementById('flPanel')
    const titleEl = shadow.getElementById('flTitle')
    const subEl = shadow.getElementById('flSub')
    const fieldsEl = shadow.getElementById('flFields')
    const statusEl = shadow.getElementById('flStatus')
    const pickBtn = shadow.getElementById('flPickBtn')
    const closeBtn = shadow.getElementById('flClose')
    const applyBtn = shadow.getElementById('flApply')
    const copyAiBtn = shadow.getElementById('flCopyAi')
    const resetBtn = shadow.getElementById('flReset')
    const studioBtn = shadow.getElementById('flStudioBtn')

    function showStatus(msg, warn = false) {
      statusEl.textContent = msg
      statusEl.className = 'fl-status show' + (warn ? ' warn' : '')
    }

    function clearStatus() {
      statusEl.className = 'fl-status'
      statusEl.textContent = ''
    }

    function setPickMode(nextPick) {
      mode = nextPick ? 'pick' : 'interact'
      pickBtn.classList.toggle('active', mode === 'pick')
      pickBtn.textContent =
        mode === 'pick' ? tr('选取中 (Esc)', 'Picking…') : tr('点选微调', 'Pick')
      if (mode !== 'pick') hoverBox.style.display = 'none'
      paint(selectBox, selectedEl, Boolean(selectedEl))
    }

    pickBtn.addEventListener('click', () => setPickMode(mode !== 'pick'))
    if (studioBtn && studioUrl) {
      studioBtn.addEventListener('click', () => window.open(studioUrl, '_blank'))
    }

    function revertDomPreview() {
      if (!selectedEl) return
      selectedEl.setAttribute('style', baselineInlineStyle)
      if (!baselineInlineStyle) selectedEl.removeAttribute('style')
      if (baselineText !== null && stagedText !== undefined) {
        selectedEl.textContent = baselineText
      }
      stagedTweaks.clear()
      stagedText = undefined
      paint(selectBox, selectedEl, true)
    }

    closeBtn.addEventListener('click', () => {
      panelEl.classList.remove('open')
      selectedEl = null
      selectBox.style.display = 'none'
      setPickMode(false)
    })

    resetBtn.addEventListener('click', () => {
      if (!selectedEl) return
      revertDomPreview()
      renderInspector(selectedEl)
      clearStatus()
    })

    function stepNumericCss(raw, delta) {
      const m = String(raw || '')
        .trim()
        .match(/^(-?\d+(?:\.\d+)?)(px|rem|em|%)?$/)
      if (!m) return null
      const unit = m[2] || 'px'
      const next = Math.round((Number(m[1]) + delta) * 100) / 100
      return `${next}${unit}`
    }

    const CONTROL_DEFS = [
      ['padding', tr('内边距 Padding', 'Padding'), 'padding'],
      ['margin', tr('外边距 Margin', 'Margin'), 'margin'],
      ['gap', tr('间距 Gap', 'Gap'), 'gap'],
      ['border-radius', tr('圆角 Radius', 'Radius'), 'borderRadius'],
      ['font-size', tr('字号 Size', 'Font Size'), 'fontSize'],
      ['font-weight', tr('字重 Weight', 'Weight'), 'fontWeight'],
      ['color', tr('文字颜色 Text', 'Text Color'), 'color', true],
      ['background-color', tr('背景色 Fill', 'Background'), 'backgroundColor', true]
    ]

    function applyLiveTweak(prop, value) {
      if (!selectedEl || !baselineDesc) return
      const clean = value.trim()
      if (!clean) return
      const keyMap = {
        padding: 'padding',
        margin: 'margin',
        gap: 'gap',
        'border-radius': 'borderRadius',
        'font-size': 'fontSize',
        'font-weight': 'fontWeight',
        color: 'color',
        'background-color': 'backgroundColor'
      }
      const before = baselineDesc.styles[keyMap[prop]] || ''
      selectedEl.style.setProperty(prop, clean, 'important')
      stagedTweaks.set(prop, { prop, before, after: clean })
      paint(selectBox, selectedEl, true)
      void syncMcpSelection()
    }

    function renderInspector(el) {
      baselineDesc = describe(el)
      baselineInlineStyle = el.getAttribute('style') || ''
      baselineText = baselineDesc.text ? el.textContent : null
      stagedTweaks.clear()
      stagedText = undefined
      clearStatus()

      const comp = baselineDesc.component ? `${baselineDesc.component} · ` : ''
      titleEl.textContent = `${comp}<${baselineDesc.tag}>`
      const loc = baselineDesc.sourceFile
        ? `${baselineDesc.sourceFile.split('/').slice(-2).join('/')}${baselineDesc.sourceLine ? ':' + baselineDesc.sourceLine : ''}`
        : baselineDesc.className
          ? '.' + baselineDesc.className.trim().split(/\s+/).slice(0, 3).join('.')
          : `${Math.round(baselineDesc.bounds.width)}×${Math.round(baselineDesc.bounds.height)}px`
      subEl.textContent = loc

      fieldsEl.innerHTML = ''

      if (baselineDesc.text) {
        const wrapField = document.createElement('div')
        wrapField.className = 'fl-field wide'
        const lbl = document.createElement('label')
        lbl.textContent = tr('文本内容 Text', 'Text Content')
        const inp = document.createElement('input')
        inp.type = 'text'
        inp.value = baselineDesc.text
        inp.addEventListener('input', () => {
          if (!selectedEl) return
          selectedEl.textContent = inp.value
          stagedText = inp.value
          paint(selectBox, selectedEl, true)
          void syncMcpSelection()
        })
        wrapField.append(lbl, inp)
        fieldsEl.appendChild(wrapField)
      }

      for (const [prop, label, styleKey, isColor] of CONTROL_DEFS) {
        const wrapField = document.createElement('div')
        wrapField.className = isColor ? 'fl-field wide' : 'fl-field'
        const lbl = document.createElement('label')
        lbl.textContent = label
        const row = document.createElement('div')
        row.className = 'fl-input-row'

        const inp = document.createElement('input')
        inp.type = 'text'
        inp.value = baselineDesc.styles[styleKey] || ''

        if (isColor) {
          const swatch = document.createElement('input')
          swatch.type = 'color'
          swatch.value = toHex(inp.value)
          swatch.addEventListener('input', () => {
            inp.value = swatch.value
            applyLiveTweak(prop, swatch.value)
          })
          row.appendChild(swatch)
        }

        inp.addEventListener('change', () => applyLiveTweak(prop, inp.value))
        inp.addEventListener('keydown', (ke) => {
          ke.stopPropagation()
          if (ke.key === 'Enter') {
            applyLiveTweak(prop, inp.value)
          } else if (ke.key === 'ArrowUp' || ke.key === 'ArrowDown') {
            const delta = (ke.key === 'ArrowUp' ? 1 : -1) * (ke.shiftKey ? 4 : 1)
            const stepped = stepNumericCss(inp.value, delta)
            if (stepped) {
              ke.preventDefault()
              inp.value = stepped
              applyLiveTweak(prop, stepped)
            }
          }
        })

        row.appendChild(inp)
        wrapField.append(lbl, row)
        fieldsEl.appendChild(wrapField)
      }

      panelEl.classList.add('open')
      paint(selectBox, el, true)
      void syncMcpSelection()
    }

    onHudPicked = (el) => {
      if (selectedEl && selectedEl !== el && (stagedTweaks.size > 0 || stagedText !== undefined)) {
        revertDomPreview()
      }
      selectedEl = el
      setPickMode(false)
      renderInspector(el)
    }

    applyBtn.addEventListener('click', async () => {
      if (!selectedEl || !baselineDesc) return
      if (!stagedTweaks.size && stagedText === undefined) {
        showStatus(tr('请先修改任意属性或文本', 'Tweak a style or text value first'), true)
        return
      }
      try {
        const res = await fetch(bridgeBase + '/quick-patch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Frameleaf-Token': bridgeToken
          },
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
                '动态或共享类名：请点「复制给 AI」或进完整工作台',
                'Dynamic/shared class — click Copy for AI or Studio ↗'
              ),
            true
          )
          return
        }
        // Clear temporary inline !important preview so HMR stylesheet/class takes effect cleanly.
        selectedEl.setAttribute('style', baselineInlineStyle)
        if (!baselineInlineStyle) selectedEl.removeAttribute('style')
        stagedTweaks.clear()
        stagedText = undefined
        showStatus(
          tr(`✓ 已按最小 Diff 写回 ${data.path}`, `✓ Minimal diff written to ${data.path}`)
        )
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
          ? '# Frameleaf 视觉精修上下文（请按最小 Diff 修改源码）'
          : '# Frameleaf Visual Tweak Context (Apply Minimal Diff)',
        '',
        `- **${tr('源码位置', 'Source')}**: \`${loc}\``,
        ...(baselineDesc.component
          ? [`- **${tr('组件', 'Component')}**: \`${baselineDesc.component}\``]
          : []),
        `- **${tr('目标元素', 'Element')}**: \`<${baselineDesc.tag}>\`${baselineDesc.className ? ` class="${baselineDesc.className}"` : ''}`,
        `- **${tr('路由', 'Route')}**: \`${location.pathname + location.search}\``
      ]
      if (stagedText !== undefined && stagedText !== baselineDesc.text) {
        lines.push(
          '',
          `## ${tr('文案变更', 'Text Change')}`,
          `- ${JSON.stringify(baselineDesc.text)} → ${JSON.stringify(stagedText)}`
        )
      }
      if (stagedTweaks.size > 0) {
        lines.push('', `## ${tr('视觉属性微调', 'Requested Visual Tweaks')}`)
        for (const t of stagedTweaks.values()) {
          lines.push(`- **${t.prop}**: \`${t.before || 'current'}\` → \`${t.after}\``)
        }
      }
      lines.push(
        '',
        `## ${tr('修改约束', 'Guardrails')}`,
        isZh
          ? '- 仅修改目标元素的最小必要样式/类名（优先复用现有 Tailwind 原子类或 CSS 变量），保留原有交互与代码格式。'
          : '- Apply the smallest possible diff using existing Tailwind utilities or CSS tokens; preserve formatting and component logic.'
      )
      try {
        await navigator.clipboard.writeText(lines.join('\n'))
        showStatus(
          tr(
            '✓ 已复制！可直接粘贴给 Cursor / Claude Code',
            '✓ Copied! Paste into Cursor or Claude Code'
          )
        )
      } catch {
        showStatus(tr('剪贴板不可用', 'Clipboard unavailable'), true)
      }
    })

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (mode === 'pick') {
          setPickMode(false)
        } else if (panelEl.classList.contains('open')) {
          panelEl.classList.remove('open')
          selectedEl = null
          selectBox.style.display = 'none'
        }
      }
    })
  }

  document.addEventListener(
    'pointermove',
    (e) => {
      if (mode !== 'pick' && !(onHudPicked && e.altKey)) {
        if (hoverBox.style.display !== 'none') hoverBox.style.display = 'none'
        return
      }
      const target = e.target instanceof Element && !isOverlayEl(e.target) ? e.target : null
      hoveredEl = target
      paint(hoverBox, target, true)
    },
    true
  )

  document.addEventListener(
    'click',
    (e) => {
      const altQuickPick = Boolean(onHudPicked && e.altKey)
      if (mode !== 'pick' && !altQuickPick) return
      let target = e.target instanceof Element && !isOverlayEl(e.target) ? e.target : null
      if (!target) return
      if (
        inIframe &&
        e.altKey &&
        target.parentElement &&
        target.parentElement !== document.documentElement
      ) {
        target = target.parentElement
      }
      e.preventDefault()
      e.stopPropagation()
      if (onHudPicked) {
        onHudPicked(target)
        return
      }
      selectedEl = target
      paint(selectBox, target)
      postToParent({
        flBridge: true,
        type: 'picked',
        element: describe(target),
        selectedId: selectedIdOf(),
        route: location.pathname + location.search
      })
    },
    true
  )

  window.addEventListener(
    'scroll',
    () => {
      paint(selectBox, selectedEl, Boolean(onHudPicked && selectedEl))
      paint(hoverBox, hoveredEl)
    },
    true
  )
  window.addEventListener('resize', () => {
    paint(selectBox, selectedEl, Boolean(onHudPicked && selectedEl))
    paint(hoverBox, hoveredEl)
  })

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !isLoopback(e.origin)) return
    const d = e.data
    if (!d || !d.flBridge) return
    parentOrigin = e.origin
    blockedParent = false
    if (d.type === 'mode') {
      mode = d.mode === 'interact' ? 'interact' : 'pick'
      if (mode !== 'pick') {
        hoverBox.style.display = 'none'
        selectBox.style.display = 'none'
      } else paint(selectBox, selectedEl)
    } else if (d.type === 'previewRules' && Array.isArray(d.rules)) {
      previewRules(d.rules)
    } else if (d.type === 'previewStyle' && selectedEl && d.prop) {
      selectedEl.style.setProperty(d.prop, d.value, 'important')
      paint(selectBox, selectedEl)
      postToParent({
        flBridge: true,
        type: 'picked',
        element: describe(selectedEl),
        route: location.pathname + location.search
      })
    } else if (d.type === 'previewText' && selectedEl && typeof d.text === 'string') {
      selectedEl.textContent = d.text
      paint(selectBox, selectedEl)
      postToParent({
        flBridge: true,
        type: 'picked',
        element: describe(selectedEl),
        selectedId: selectedIdOf(),
        route: location.pathname + location.search
      })
    } else if (d.type === 'selectById' && typeof d.id === 'string') {
      const target = nodeMap.get(d.id)
      if (target && target.isConnected) {
        selectedEl = target
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        paint(selectBox, target)
        postToParent({
          flBridge: true,
          type: 'picked',
          element: describe(target),
          selectedId: d.id,
          route: location.pathname + location.search
        })
      }
    }
  })

  if (inIframe && document.body) {
    new MutationObserver(sendTree).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'id']
    })
  }
  postToParent({ flBridge: true, type: 'ready', route: location.pathname + location.search })
  sendTree()
})()
