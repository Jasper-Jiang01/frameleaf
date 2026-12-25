// Frameleaf Local Dev Bridge
// Exposes a strictly loopback-only HTTP bridge & dev-server proxy for real local
// frontend projects so Frameleaf renders the target project's native Dev Server
// (100% faithful private UI libs, Tailwind v4, plugins, APIs) and applies
// verified minimal diffs directly to disk with instant HMR.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdir, open, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, relative, resolve, sep } from 'node:path'

const args = process.argv.slice(2)
const flagValues = new Set(['--port', '--url'])
let dirArg = ''
for (let i = 0; i < args.length; i++) {
  if (flagValues.has(args[i])) {
    i++
    continue
  }
  if (!args[i].startsWith('-')) {
    dirArg = args[i]
    break
  }
}
if (!dirArg) {
  console.error(
    '用法：npm run bridge -- <本地项目目录> [--port 5390] [--url http://localhost:5174]'
  )
  process.exit(1)
}
const portFlag = args.indexOf('--port')
const urlFlag = args.indexOf('--url')
const port =
  portFlag >= 0 && args[portFlag + 1] !== undefined
    ? Number(args[portFlag + 1])
    : Number(process.env.PORT || 5390)
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('无效端口号：' + String(portFlag >= 0 ? args[portFlag + 1] : process.env.PORT))
  process.exit(1)
}
const rawTargetUrl = urlFlag >= 0 ? args[urlFlag + 1] || '' : ''
let targetOrigin = ''
if (rawTargetUrl) {
  const parsed = new URL(rawTargetUrl)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    console.error('出于安全限制，--url 仅支持本机回环地址（localhost / 127.0.0.1）')
    process.exit(1)
  }
  targetOrigin = parsed.origin
}
const root = resolve(dirArg)
const token = process.env.FRAMELEAF_BRIDGE_TOKEN || randomBytes(16).toString('hex')

const skipDir = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor'])
const skipExt = /\.(pem|key|p12|pfx|jks|keystore|crt|cer|env|zip|tar|gz|7z|db|sqlite|log)$/i
const textExt = /\.(vue|html?|css|[cm]?[jt]sx?|jsonc?|scss|sass|less|md|txt)$/i

async function scanFiles(dir, list = []) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith('.') || skipDir.has(entry.name)) continue
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      await scanFiles(full, list)
    } else if (entry.isFile() && !skipExt.test(entry.name) && textExt.test(entry.name)) {
      const info = await stat(full)
      if (info.size > 2 * 1024 * 1024) continue
      const rel = relative(root, full).split(sep).join('/')
      list.push({ path: rel, size: info.size })
    }
    if (list.length >= 1000) break
  }
  return list
}

function safeTarget(relPath) {
  if (typeof relPath !== 'string' || !relPath || relPath.includes('\0') || relPath.startsWith('/'))
    return null
  const full = resolve(root, relPath)
  if (full !== root && !full.startsWith(root + sep)) return null
  return full
}

function readJson(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let totalBytes = 0
    let aborted = false
    req.on('data', (chunk) => {
      if (aborted) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytes += buf.length
      if (totalBytes > 10 * 1024 * 1024) {
        aborted = true
        req.destroy()
        rejectBody(Error('Body too large'))
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (aborted) return
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolveBody(raw ? JSON.parse(raw) : {})
      } catch {
        rejectBody(Error('Invalid JSON'))
      }
    })
    req.on('error', (err) => {
      if (!aborted) rejectBody(err)
    })
  })
}

function corsHeaders(origin) {
  const allowed =
    typeof origin === 'string' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  return {
    'Content-Type': 'application/json; charset=utf-8',
    ...(allowed ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Frameleaf-Token'
  }
}

// Lightweight overlay injected into proxied local dev HTML for visual picking & live style preview.
const overlayScript = `(() => {
  if (window.__flBridgeOverlay) return
  window.__flBridgeOverlay = true
  let mode = 'pick'
  let selectedEl = null
  let hoveredEl = null
  const nodeMap = new Map()
  const hoverBox = document.createElement('div')
  const selectBox = document.createElement('div')
  for (const [el, color, dashed] of [[hoverBox, '#14b8a6', true], [selectBox, '#7c3aed', false]]) {
    el.setAttribute('data-fl-overlay', '1')
    Object.assign(el.style, {
      position: 'fixed', pointerEvents: 'none', zIndex: '2147483646',
      border: (dashed ? '1.5px dashed ' : '2px solid ') + color,
      borderRadius: '3px', display: 'none', boxSizing: 'border-box'
    })
    document.documentElement.appendChild(el)
  }
  function paint(box, el) {
    if (!el || !el.isConnected || mode !== 'pick') { box.style.display = 'none'; return }
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) { box.style.display = 'none'; return }
    Object.assign(box.style, {
      display: 'block', left: r.left + 'px', top: r.top + 'px',
      width: r.width + 'px', height: r.height + 'px'
    })
  }
  function componentOf(el) {
    for (let cur = el; cur; cur = cur.parentElement) {
      const fk = Object.keys(cur).find(k => k.startsWith('__reactFiber$'))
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
      const fk = Object.keys(cur).find(k => k.startsWith('__reactFiber$'))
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
    const directText = [...el.childNodes].every(n => n.nodeType === 3) ? (el.textContent || '').trim() : ''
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
      const id = 'b' + (++seq)
      nodeMap.set(id, el)
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.') : ''
      const directText = [...el.childNodes].every(n => n.nodeType === 3) ? (el.textContent || '').trim().slice(0, 28) : ''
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
    /^https?:\\/\\/(localhost|127\\.0\\.0\\.1|\\[::1\\])(:\\d+)?$/i.test(origin)
  let parentOrigin = ''
  let blockedParent = false
  if (document.referrer) {
    try {
      const refOrigin = new URL(document.referrer).origin
      if (isLoopback(refOrigin)) parentOrigin = refOrigin
      else blockedParent = true
    } catch {}
  }
  function postToParent(payload) {
    if (blockedParent || window.parent === window) return
    window.parent.postMessage(payload, parentOrigin || '*')
  }
  // Apply edits to the actual CSSOM rule to preserve specificity, inheritance and media overrides.
  // Vite may replace the sheet on HMR, so restore the old CSSRule object, never the new sheet.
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
      } catch { /* Cross-origin stylesheets are not readable. */ }
    }
    for (const {selector, prop, value, important} of rules) {
      if (!/^(?:[a-z][\\w-]*)?(?:[.#][a-z_-][\\w-]*)+$/i.test(selector)) continue
      let rule = candidates.get(selector)
      if (!rule) {
        if (!fallback.isConnected) document.head.appendChild(fallback)
        const sheet = fallback.sheet
        if (!sheet) continue
        try { rule = sheet.cssRules[sheet.insertRule(selector + '{}', sheet.cssRules.length)] }
        catch { continue }
        candidates.set(selector, rule)
      }
      if (!originals.has(rule)) originals.set(rule, rule.style.cssText)
      rule.style.setProperty(prop, value, important ? 'important' : '')
    }
    sendCounts()
    if (selectedEl?.isConnected) {
      paint(selectBox, selectedEl)
      postToParent({ flBridge: true, type: 'picked', element: describe(selectedEl), selectedId: selectedIdOf() })
    }
  }
  function sendCounts() {
    const counts = Object.create(null)
    for (const {selector} of rules) {
      try { counts[selector] ??= document.querySelectorAll(selector).length } catch {}
    }
    postToParent({ flBridge: true, type: 'ruleCounts', counts })
  }
  let treeTimer = null
  function sendTree() {
    clearTimeout(treeTimer)
    treeTimer = setTimeout(() => {
      if (rules.length) sendCounts()
      postToParent({ flBridge: true, type: 'tree', nodes: buildTree(), selectedId: selectedIdOf(), route: location.pathname + location.search })
    }, 60)
  }
  document.addEventListener('pointermove', (e) => {
    if (mode !== 'pick') return
    const target = e.target instanceof Element && !e.target.hasAttribute('data-fl-overlay') ? e.target : null
    hoveredEl = target
    paint(hoverBox, target)
  }, true)
  document.addEventListener('click', (e) => {
    if (mode !== 'pick') return
    let target = e.target instanceof Element && !e.target.hasAttribute('data-fl-overlay') ? e.target : null
    if (!target) return
    if (e.altKey && target.parentElement && target.parentElement !== document.documentElement) {
      target = target.parentElement
    }
    e.preventDefault()
    e.stopPropagation()
    selectedEl = target
    paint(selectBox, target)
    postToParent({ flBridge: true, type: 'picked', element: describe(target), selectedId: selectedIdOf(), route: location.pathname + location.search })
  }, true)
  window.addEventListener('scroll', () => { paint(selectBox, selectedEl); paint(hoverBox, hoveredEl) }, true)
  window.addEventListener('resize', () => { paint(selectBox, selectedEl); paint(hoverBox, hoveredEl) })
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !isLoopback(e.origin)) return
    const d = e.data
    if (!d || !d.flBridge) return
    parentOrigin = e.origin
    blockedParent = false
    if (d.type === 'mode') {
      mode = d.mode === 'interact' ? 'interact' : 'pick'
      if (mode !== 'pick') { hoverBox.style.display = 'none'; selectBox.style.display = 'none' }
      else paint(selectBox, selectedEl)
    } else if (d.type === 'previewRules' && Array.isArray(d.rules)) {
      previewRules(d.rules)
    } else if (d.type === 'previewStyle' && selectedEl && d.prop) {
      selectedEl.style.setProperty(d.prop, d.value, 'important')
      paint(selectBox, selectedEl)
      postToParent({ flBridge: true, type: 'picked', element: describe(selectedEl), route: location.pathname + location.search })
    } else if (d.type === 'previewText' && selectedEl && typeof d.text === 'string') {
      selectedEl.textContent = d.text
      paint(selectBox, selectedEl)
      postToParent({ flBridge: true, type: 'picked', element: describe(selectedEl), selectedId: selectedIdOf(), route: location.pathname + location.search })
    } else if (d.type === 'selectById' && typeof d.id === 'string') {
      const target = nodeMap.get(d.id)
      if (target && target.isConnected) {
        selectedEl = target
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        paint(selectBox, target)
        postToParent({ flBridge: true, type: 'picked', element: describe(target), selectedId: d.id, route: location.pathname + location.search })
      }
    }
  })
  if (document.body) {
    new MutationObserver(sendTree).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] })
  }
  postToParent({ flBridge: true, type: 'ready', route: location.pathname + location.search })
  sendTree()
})();`

const frameAncestorsCsp =
  'frame-ancestors http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*'

function injectOverlayHtml(html) {
  const inject = '<script src="/__frameleaf_overlay.js"></script>'
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, (m) => inject + m)
  if (/<body\b[^>]*>/i.test(html)) return html.replace(/<body\b[^>]*>/i, (m) => m + inject)
  if (/<!doctype\b[^>]*>/i.test(html)) return html.replace(/<!doctype\b[^>]*>/i, (m) => m + inject)
  return inject + html
}

async function proxyDevServer(req, res, url) {
  const upstreamUrl = new URL(url.pathname + url.search, targetOrigin)
  const headers = { ...req.headers, host: upstreamUrl.host }
  delete headers['accept-encoding']
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const upstream = await fetch(upstreamUrl, {
    method: req.method,
    headers,
    redirect: 'manual',
    ...(hasBody ? { body: req, duplex: 'half' } : {})
  })
  const outHeaders = {}
  upstream.headers.forEach((v, k) => {
    const low = k.toLowerCase()
    if (
      low === 'x-frame-options' ||
      low === 'content-security-policy' ||
      low === 'content-encoding' ||
      low === 'content-length' ||
      low === 'transfer-encoding' ||
      low === 'set-cookie'
    )
      return
    outHeaders[k] = v
  })
  const cookies = upstream.headers.getSetCookie?.()
  if (cookies?.length) outHeaders['set-cookie'] = cookies
  outHeaders['content-security-policy'] = frameAncestorsCsp
  const ct = upstream.headers.get('content-type') || ''
  if (ct.includes('text/html')) {
    const html = injectOverlayHtml(await upstream.text())
    res.writeHead(upstream.status, { ...outHeaders, 'content-type': ct })
    res.end(html)
  } else {
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.writeHead(upstream.status, outHeaders)
    res.end(buf)
  }
}

const server = createServer(async (req, res) => {
  const headers = corsHeaders(req.headers.origin)
  const send = (code, data) => {
    res.writeHead(code, headers)
    res.end(JSON.stringify(data))
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, headers)
    res.end()
    return
  }
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  try {
    if (req.method === 'GET' && url.pathname === '/__frameleaf_overlay.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' })
      res.end(overlayScript)
      return
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      const files = await scanFiles(root)
      const authed = req.headers['x-frameleaf-token'] === token
      return send(200, {
        ok: true,
        project: basename(root),
        ...(authed ? { root } : {}),
        targetUrl: targetOrigin,
        filesCount: files.length
      })
    }
    if (req.method === 'GET' && url.pathname === '/files') {
      if (req.headers['x-frameleaf-token'] !== token) {
        return send(401, { error: 'Missing or invalid X-Frameleaf-Token' })
      }
      const files = await scanFiles(root)
      return send(200, { files })
    }
    if (req.method === 'GET' && url.pathname === '/bundle') {
      if (req.headers['x-frameleaf-token'] !== token) {
        return send(401, { error: 'Missing or invalid X-Frameleaf-Token' })
      }
      const list = await scanFiles(root)
      const sources = []
      for (const item of list) {
        const full = safeTarget(item.path)
        if (!full) continue
        sources.push({ path: item.path, text: await readFile(full, 'utf8') })
      }
      return send(200, {
        ok: true,
        project: basename(root),
        targetUrl: targetOrigin,
        sources
      })
    }
    if (req.method === 'POST' && url.pathname === '/write') {
      if (req.headers['x-frameleaf-token'] !== token) {
        return send(401, { error: 'Missing or invalid X-Frameleaf-Token' })
      }
      const { files } = await readJson(req)
      if (!Array.isArray(files) || !files.length) {
        return send(400, { error: 'Invalid files payload' })
      }
      const conflicts = []
      const verified = []
      for (const item of files) {
        const full = safeTarget(item.path)
        if (!full || typeof item.next !== 'string') {
          return send(400, { error: 'Invalid file entry: ' + String(item?.path) })
        }
        if (item.created) {
          try {
            await stat(full)
            conflicts.push(item.path)
            continue
          } catch (err) {
            if (err?.code !== 'ENOENT') {
              return send(500, { error: `Failed to inspect ${item.path}: ${err?.message || err}` })
            }
          }
          verified.push({ path: item.path, full, next: item.next, created: true, prevText: '' })
        } else {
          if (typeof item.expected !== 'string') {
            return send(400, {
              error: 'Missing expected baseline for update: ' + String(item.path)
            })
          }
          try {
            const disk = await readFile(full, 'utf8')
            if (disk !== item.expected) {
              conflicts.push(item.path)
              continue
            }
            verified.push({
              path: item.path,
              full,
              next: item.next,
              created: false,
              prevText: disk
            })
          } catch {
            conflicts.push(item.path)
            continue
          }
        }
      }
      if (conflicts.length) {
        return send(409, {
          error: 'Conflict: target path exists or disk content no longer matches expected baseline',
          conflicts
        })
      }
      const committed = []
      try {
        for (const item of verified) {
          await mkdir(dirname(item.full), { recursive: true })
          if (item.created) {
            const fh = await open(item.full, 'wx')
            try {
              await fh.writeFile(item.next, 'utf8')
            } finally {
              await fh.close()
            }
          } else {
            await writeFile(item.full, item.next, 'utf8')
          }
          committed.push(item)
        }
      } catch (err) {
        const rolledBack = []
        const unrecovered = []
        for (let i = committed.length - 1; i >= 0; i--) {
          const done = committed[i]
          try {
            const cur = await readFile(done.full, 'utf8')
            if (cur !== done.next) {
              unrecovered.push(done.path)
              continue
            }
            if (done.created) {
              await unlink(done.full)
            } else {
              await writeFile(done.full, done.prevText, 'utf8')
            }
            rolledBack.push(done.path)
          } catch {
            unrecovered.push(done.path)
          }
        }
        const status = err?.code === 'EEXIST' ? 409 : 500
        return send(status, {
          error: err instanceof Error ? err.message : String(err),
          ...(err?.code === 'EEXIST'
            ? { conflicts: [verified[committed.length]?.path].filter(Boolean) }
            : {}),
          rolledBack,
          unrecovered
        })
      }
      return send(200, { ok: true, written: verified.map((v) => v.path) })
    }
    if (req.method === 'POST' && url.pathname === '/patch') {
      if (req.headers['x-frameleaf-token'] !== token) {
        return send(401, { error: 'Missing or invalid X-Frameleaf-Token' })
      }
      const { path, from, to, insert, expected } = await readJson(req)
      const full = safeTarget(path)
      if (!full || typeof from !== 'number' || typeof to !== 'number' || typeof insert !== 'string')
        return send(400, { error: 'Invalid patch payload' })
      const current = await readFile(full, 'utf8')
      if (from < 0 || to < from || to > current.length)
        return send(409, { error: 'Patch range out of bounds; file changed on disk' })
      if (typeof expected === 'string' && current.slice(from, to) !== expected) {
        return send(409, {
          error: 'Conflict: disk content no longer matches expected baseline',
          actual: current.slice(from, to)
        })
      }
      const next = current.slice(0, from) + insert + current.slice(to)
      await writeFile(full, next, 'utf8')
      return send(200, { ok: true, path, bytesWritten: Buffer.byteLength(next, 'utf8') })
    }
    if (targetOrigin) {
      return await proxyDevServer(req, res, url)
    }
    return send(404, { error: 'Not found' })
  } catch (err) {
    return send(500, { error: err instanceof Error ? err.message : String(err) })
  }
})

server.listen(port, '127.0.0.1', () => {
  const addr = server.address()
  const actualPort = typeof addr === 'object' && addr ? addr.port : port
  console.log(
    JSON.stringify({
      ready: true,
      url: `http://127.0.0.1:${actualPort}`,
      project: basename(root),
      targetUrl: targetOrigin,
      token
    })
  )
})
