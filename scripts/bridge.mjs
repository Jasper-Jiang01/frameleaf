// Frameleaf Local Dev Bridge
// Exposes a strictly loopback-only HTTP bridge & dev-server proxy for real local
// frontend projects so Frameleaf renders the target project's native Dev Server
// (100% faithful private UI libs, Tailwind v4, plugins, APIs), supports the In-Page
// Floating HUD, syncs selection state to `--mcp`, and writes verified minimal diffs.

import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, open, readdir, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const overlayClientPath = resolve(__dirname, 'overlay-client.js')
const overlayScript = await readFile(overlayClientPath, 'utf8')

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
    'Usage: npm run bridge -- <project-dir> [--port 5390] [--url http://localhost:5174]'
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
const realRoot = await realpath(root).catch(() => root)
const token = process.env.FRAMELEAF_BRIDGE_TOKEN || randomBytes(16).toString('hex')
const studioUrl = process.env.FRAMELEAF_STUDIO_URL || ''

let latestSelection = null

const skipDir = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor', '.next'])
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

// --- Zero-Dep Minimal Quick-Patch Engine for In-Page Floating HUD ---
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function lineOfOffset(text, offset) {
  let line = 1
  for (let i = 0; i < offset; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

const TW_RADIUS = {
  '0px': 'rounded-none',
  '2px': 'rounded-xs',
  '4px': 'rounded-sm',
  '6px': 'rounded-md',
  '8px': 'rounded-lg',
  '12px': 'rounded-xl',
  '16px': 'rounded-2xl',
  '24px': 'rounded-3xl',
  '9999px': 'rounded-full'
}

const TW_PX_SCALE = {
  '0px': '0',
  '4px': '1',
  '8px': '2',
  '12px': '3',
  '16px': '4',
  '20px': '5',
  '24px': '6',
  '32px': '8',
  '40px': '10',
  '48px': '12'
}

const TW_FONT_SIZE = {
  '12px': 'text-xs',
  '14px': 'text-sm',
  '16px': 'text-base',
  '18px': 'text-lg',
  '20px': 'text-xl',
  '24px': 'text-2xl',
  '30px': 'text-3xl',
  '36px': 'text-4xl'
}

const TW_FONT_WEIGHT = {
  300: 'font-light',
  400: 'font-normal',
  500: 'font-medium',
  600: 'font-semibold',
  700: 'font-bold'
}

function tailwindTokensFor(prop, rawValue) {
  const val = String(rawValue || '').trim()
  if (!val || /[;"'`{}]/.test(val)) return null
  const bracketSafe = val.replace(/\s+/g, '_')

  if (prop === 'border-radius') {
    const token = TW_RADIUS[val] || `rounded-[${bracketSafe}]`
    return {
      removeRe: /^rounded(?:-(?:none|xs|sm|md|lg|xl|2xl|3xl|full|\[[^\]]+\]))?$/,
      add: [token]
    }
  }
  if (prop === 'gap') {
    const step = TW_PX_SCALE[val]
    const token = step ? `gap-${step}` : `gap-[${bracketSafe}]`
    return { removeRe: /^gap-(?:\d+(?:\.\d+)?|px|\[[^\]]+\])$/, add: [token] }
  }
  if (prop === 'padding' || prop === 'margin') {
    const pfx = prop === 'padding' ? 'p' : 'm'
    const parts = val.split(/\s+/)
    const removeRe = new RegExp(`^${pfx}[xytrbl]?-(?:\\d+(?:\\.\\d+)?|px|auto|\\[[^\\]]+\\])$`)
    if (parts.length === 1) {
      const s = TW_PX_SCALE[parts[0]]
      return { removeRe, add: [s ? `${pfx}-${s}` : `${pfx}-[${parts[0]}]`] }
    }
    if (parts.length === 2) {
      const sy = TW_PX_SCALE[parts[0]]
      const sx = TW_PX_SCALE[parts[1]]
      return {
        removeRe,
        add: [
          sy ? `${pfx}y-${sy}` : `${pfx}y-[${parts[0]}]`,
          sx ? `${pfx}x-${sx}` : `${pfx}x-[${parts[1]}]`
        ]
      }
    }
    return { removeRe, add: [`${pfx}-[${bracketSafe}]`] }
  }
  if (prop === 'font-size') {
    const token = TW_FONT_SIZE[val] || `text-[${bracketSafe}]`
    return {
      removeRe: /^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[\d+[^\]]*\])$/,
      add: [token]
    }
  }
  if (prop === 'font-weight') {
    const token = TW_FONT_WEIGHT[val] || `font-[${bracketSafe}]`
    return {
      removeRe:
        /^font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[\d+\])$/,
      add: [token]
    }
  }
  if (prop === 'background-color') {
    return {
      removeRe: /^bg-(?!gradient|none|clip|origin|repeat|center|cover|contain)[a-z0-9[\]#.,%-]+$/i,
      add: [`bg-[${bracketSafe}]`]
    }
  }
  if (prop === 'color') {
    return {
      removeRe:
        /^text-(?!(?:xs|sm|base|lg|xl|[2-9]xl|left|center|right|justify|wrap|nowrap|balance|pretty|\[\d+[^\]]*\])$)[a-z0-9[\]#.,%-]+$/i,
      add: [`text-[${bracketSafe}]`]
    }
  }
  return null
}

async function applyQuickPatch(element, tweaks, nextText) {
  const list = await scanFiles(root)
  const sources = []
  for (const item of list) {
    const full = safeTarget(item.path)
    if (!full) continue
    sources.push({ path: item.path, full, text: await readFile(full, 'utf8') })
  }

  let preferredPath = ''
  if (element?.sourceFile) {
    const norm = String(element.sourceFile).replace(/\\/g, '/').split(/[?#]/)[0]
    for (const s of sources) {
      if (norm === s.path || norm.endsWith('/' + s.path)) {
        if (!preferredPath || s.path.length > preferredPath.length) preferredPath = s.path
      }
    }
  }
  if (!preferredPath && element?.component) {
    const re = new RegExp(`(^|/)${escapeRe(element.component)}\\.(tsx|jsx|vue)$`, 'i')
    preferredPath = sources.find((s) => re.test(s.path))?.path || ''
  }

  const usesTailwind = sources.some(
    (s) =>
      (s.path.endsWith('package.json') && s.text.includes('tailwindcss')) ||
      (s.path.endsWith('.css') && /@tailwind\b|@import\s+["']tailwindcss/i.test(s.text))
  )

  const templateFiles = [
    ...sources.filter((s) => s.path === preferredPath && /\.(tsx|jsx|vue|html?)$/i.test(s.path)),
    ...sources.filter((s) => s.path !== preferredPath && /\.(tsx|jsx|vue|html?)$/i.test(s.path))
  ]

  let touchedFile = null

  // 1) Optional static text edit
  if (typeof nextText === 'string' && element?.text && nextText !== element.text && element?.tag) {
    const safeTag = String(element.tag).toLowerCase()
    const re = new RegExp(
      `(>\\s*)(${escapeRe(element.text.trim())})(\\s*<\\/${escapeRe(safeTag)}\\s*>)`,
      'g'
    )
    const matches = []
    for (const file of templateFiles) {
      for (const m of file.text.matchAll(re)) {
        let score = 10
        if (file.path === preferredPath) score += 20
        const beforeCtx = file.text.slice(Math.max(0, m.index - 180), m.index)
        if (
          element.className &&
          element.className.split(/\s+/).some((c) => c.length > 2 && beforeCtx.includes(c))
        ) {
          score += 30
        }
        matches.push({
          file,
          start: m.index + m[1].length,
          end: m.index + m[1].length + m[2].length,
          score
        })
      }
    }
    matches.sort((a, b) => b.score - a.score)
    if (!matches.length || (matches.length > 1 && matches[0].score === matches[1].score)) {
      return { ok: false, error: 'Ambiguous or dynamic text node — use Copy for AI or Studio ↗' }
    }
    const best = matches[0]
    const safe = nextText.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    best.file.text = best.file.text.slice(0, best.start) + safe + best.file.text.slice(best.end)
    touchedFile = best.file
  }

  // 2) Style tweaks (Tailwind static className/cn() OR unique CSS rule)
  if (Array.isArray(tweaks) && tweaks.length > 0) {
    let patchedStyles = false
    const rawClass = String(element?.className || '')
      .trim()
      .replace(/\s+/g, ' ')

    if (usesTailwind && rawClass && element?.tag) {
      const wanted = rawClass.split(' ')
      const runtimeSet = new Set(wanted)
      const attrRe = /\b(className|class)\s*=\s*(["'])([^"']+)\2/g
      const helperRe =
        /\bclassName\s*=\s*\{\s*(cn|clsx|twMerge|cx)\s*\(\s*(["'])([^"'\\]+)\2(?=\s*[,)])/g
      const candidates = []

      const scoreMatch = (file, from, to, base) => {
        let s = base
        if (file.path === preferredPath) s += 15
        const nearby = file.text.slice(
          Math.max(0, from - 120),
          Math.min(file.text.length, to + 160)
        )
        if (new RegExp(`<${escapeRe(element.tag)}\\b`, 'i').test(nearby)) s += 20
        if (element.text && nearby.includes(element.text)) s += 20
        if (
          element.sourceLine > 0 &&
          Math.abs(lineOfOffset(file.text, from) - element.sourceLine) <= 5
        )
          s += 20
        return s
      }

      for (const file of templateFiles) {
        for (const m of file.text.matchAll(attrRe)) {
          const val = m[3]
          const norm = val.trim().replace(/\s+/g, ' ')
          let base = norm === rawClass ? 100 : 0
          if (!base) {
            const set = new Set(norm.split(' '))
            if (wanted.every((t) => set.has(t))) base = 65
          }
          if (!base) continue
          const valStart = m.index + m[0].indexOf(m[2]) + 1
          candidates.push({
            file,
            valStart,
            valEnd: valStart + val.length,
            val,
            score: scoreMatch(file, m.index, m.index + m[0].length, base)
          })
        }
        for (const m of file.text.matchAll(helperRe)) {
          const val = m[3]
          const norm = val.trim().replace(/\s+/g, ' ')
          const toks = norm.split(' ').filter(Boolean)
          const base =
            norm === rawClass ? 100 : toks.length && toks.every((t) => runtimeSet.has(t)) ? 80 : 0
          if (!base) continue
          const valStart = m.index + m[0].indexOf(m[2]) + 1
          candidates.push({
            file,
            valStart,
            valEnd: valStart + val.length,
            val,
            score: scoreMatch(file, m.index, m.index + m[0].length, base)
          })
        }
      }

      candidates.sort((a, b) => b.score - a.score)
      if (
        candidates.length === 1 ||
        (candidates.length > 1 && candidates[0].score > candidates[1].score)
      ) {
        const best = candidates[0]
        let tokens = best.val.trim().split(/\s+/).filter(Boolean)
        let allMapped = true
        for (const tw of tweaks) {
          const mapped = tailwindTokensFor(tw.prop, tw.after)
          if (!mapped) {
            allMapped = false
            break
          }
          tokens = tokens.filter((tok) => !mapped.removeRe.test(tok))
          tokens.push(...mapped.add)
        }
        if (allMapped) {
          const nextClass = tokens.join(' ')
          best.file.text =
            best.file.text.slice(0, best.valStart) + nextClass + best.file.text.slice(best.valEnd)
          touchedFile = best.file
          patchedStyles = true
        }
      }
    }

    // Fallback to unique CSS rule if not Tailwind-patched
    if (!patchedStyles) {
      const cssFiles = sources.filter((s) => /\.css$/i.test(s.path))
      const selectors = []
      if (element?.id) selectors.push('#' + element.id)
      if (rawClass) {
        for (const cls of rawClass.split(' ')) {
          if (/^[a-zA-Z_-][\w-]*$/.test(cls)) selectors.push('.' + cls)
        }
      }
      for (const sel of selectors) {
        const ruleRe = new RegExp(`(^|[}\\n]\\s*)(${escapeRe(sel)})\\s*\\{([^}]*)\\}`, 'gm')
        const hits = []
        for (const file of cssFiles) {
          for (const m of file.text.matchAll(ruleRe)) {
            hits.push({ file, match: m })
          }
        }
        if (hits.length === 1) {
          const { file, match } = hits[0]
          let body = match[3]
          for (const tw of tweaks) {
            const propRe = new RegExp(`(^|[;\\s])(${escapeRe(tw.prop)}\\s*:\\s*)([^;\\n}]+)`, 'i')
            if (propRe.test(body)) {
              body = body.replace(propRe, `$1$2${tw.after}`)
            } else {
              const indent = body.includes('\n') ? '\n  ' : ' '
              body =
                body.trimEnd() +
                `${body.trim().endsWith(';') || !body.trim() ? '' : ';'}${indent}${tw.prop}: ${tw.after}; `
            }
          }
          const fullStart = match.index + match[1].length
          const fullEnd = match.index + match[0].length
          file.text =
            file.text.slice(0, fullStart) + `${match[2]} {${body}}` + file.text.slice(fullEnd)
          touchedFile = file
          patchedStyles = true
          break
        }
      }
    }

    if (!patchedStyles) {
      return {
        ok: false,
        error: 'Dynamic or shared styling — click "Copy for AI" or open Full Studio ↗'
      }
    }
  }

  if (!touchedFile) {
    return { ok: false, error: 'No matching source target found' }
  }

  await writeFile(touchedFile.full, touchedFile.text, 'utf8')
  return { ok: true, path: touchedFile.path }
}

const frameAncestorsCsp =
  'frame-ancestors http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*'

function injectOverlayHtml(html) {
  const hudBoot = `<script>window.__FRAMELEAF_HUD__=${JSON.stringify({
    bridgeUrl: '',
    token,
    studioUrl
  })};</script>`
  const inject = `${hudBoot}<script src="/__frameleaf_overlay.js"></script>`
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
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'application/javascript; charset=utf-8'
      })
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
    if (url.pathname === '/selection') {
      if (req.headers['x-frameleaf-token'] !== token) {
        return send(401, { error: 'Missing or invalid X-Frameleaf-Token' })
      }
      if (req.method === 'GET') {
        return send(200, { ok: true, selection: latestSelection })
      }
      if (req.method === 'POST') {
        const body = await readJson(req)
        latestSelection = {
          updatedAt: new Date().toISOString(),
          route: typeof body.route === 'string' ? body.route : '/',
          element: body.element || null,
          tweaks: Array.isArray(body.tweaks) ? body.tweaks : [],
          note: typeof body.note === 'string' ? body.note : ''
        }
        return send(200, { ok: true })
      }
    }
    if (req.method === 'POST' && url.pathname === '/quick-patch') {
      if (req.headers['x-frameleaf-token'] !== token) {
        return send(401, { error: 'Missing or invalid X-Frameleaf-Token' })
      }
      const { element, tweaks, nextText } = await readJson(req)
      const result = await applyQuickPatch(element, tweaks, nextText)
      return send(result.ok ? 200 : 422, result)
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

const sessionHash = createHash('sha256').update(realRoot).digest('hex').slice(0, 16)
const sessionPath = join(tmpdir(), `frameleaf-session-${sessionHash}.json`)

async function cleanupSession() {
  try {
    const raw = await readFile(sessionPath, 'utf8')
    if (JSON.parse(raw)?.pid === process.pid) {
      await unlink(sessionPath)
    }
  } catch {
    // Ignore missing session file
  }
}

process.on('SIGINT', async () => {
  await cleanupSession()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await cleanupSession()
  process.exit(0)
})

server.listen(port, '127.0.0.1', async () => {
  const addr = server.address()
  const actualPort = typeof addr === 'object' && addr ? addr.port : port
  const actualUrl = `http://127.0.0.1:${actualPort}`
  try {
    await writeFile(
      sessionPath,
      JSON.stringify({
        url: actualUrl,
        token,
        root: realRoot,
        targetUrl: targetOrigin,
        pid: process.pid
      }),
      { encoding: 'utf8', mode: 0o600 }
    )
  } catch {
    // Non-fatal if tmpdir session write is unavailable
  }
  console.log(
    JSON.stringify({
      ready: true,
      url: actualUrl,
      project: basename(root),
      targetUrl: targetOrigin,
      token
    })
  )
})
