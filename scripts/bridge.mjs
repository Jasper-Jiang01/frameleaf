// uitune Universal Multi-Device Bridge
// - Zero-dependency HTTP + WebSocket proxy for Web (localhost), Desktop Clients (Electron / Tauri),
//   and Real Mobile Devices (LAN QR pairing + 60fps two-way remote sync).
// - Tunnels upstream HMR WebSockets (Vite / Next.js / Nuxt / Tauri) via raw TCP so live edits HMR instantly.
// - Resolves exact source file:line (Vite stamp, React 19 _debugStack, React 18 _debugSource, Vue __file)
//   and writes verified minimal 1-line diffs back to Tailwind CSS, Scoped CSS, JSX style, or CSS rules.

import { createServer } from 'node:http'
import { connect as netConnect } from 'node:net'
import { createHash, randomBytes } from 'node:crypto'
import { networkInterfaces, tmpdir } from 'node:os'
import { mkdir, open, readdir, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const overlayClientPath = resolve(__dirname, 'overlay-client.js')

const args = process.argv.slice(2)
const flagValues = new Set(['--port', '--url', '--host'])
let dirArg = ''
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--url' || args[i] === '--port') {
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
    'Usage: uitune-bridge <project-dir> [--port 5390] [--url http://localhost:5173] [--host]'
  )
  process.exit(1)
}

function readFlag(name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}

const port = Number(readFlag('--port', process.env.PORT || '5390'))
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('Invalid port: ' + String(port))
  process.exit(1)
}

const exposeLan = args.includes('--host')
const bindHost = exposeLan ? '0.0.0.0' : '127.0.0.1'

const rawTargetUrl = readFlag('--url', '')
let targetOrigin = ''
let targetParsed = null
if (rawTargetUrl) {
  const parsed = new URL(rawTargetUrl)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    console.error('For security, --url must point to a local dev server (localhost / 127.0.0.1)')
    process.exit(1)
  }
  targetOrigin = parsed.origin
  targetParsed = parsed
}

const root = resolve(dirArg)
const realRoot = await realpath(root).catch(() => root)
const token = process.env.UITUNE_BRIDGE_TOKEN || randomBytes(12).toString('hex')

function detectLanIp() {
  const nets = networkInterfaces()
  for (const list of Object.values(nets)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address
    }
  }
  return ''
}

const lanIp = detectLanIp()
let actualPort = port
let latestSelection = null
const connectedDevices = new Map() // socket -> { id, kind, ua, route }
let clientSeq = 0

const skipDir = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor', '.next'])
const skipExt = /\.(pem|key|p12|pfx|jks|keystore|crt|cer|env|zip|tar|gz|7z|db|sqlite|log)$/i
const textExt = /\.(vue|html?|css|[cm]?[jt]sx?|jsonc?|scss|sass|less|svelte|astro|md|txt)$/i

async function scanFiles(dir, list = []) {
  let entries = []
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return list
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || skipDir.has(entry.name)) continue
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      await scanFiles(full, list)
    } else if (entry.isFile() && !skipExt.test(entry.name) && textExt.test(entry.name)) {
      const info = await stat(full).catch(() => null)
      if (!info || info.size > 2 * 1024 * 1024) continue
      const rel = relative(root, full).split(sep).join('/')
      list.push({ path: rel, size: info.size })
    }
    if (list.length >= 1200) break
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

// Allow localhost, LAN IPs (when --host is active), and desktop client custom schemes (tauri://, app://, file://)
function corsHeaders(origin) {
  let allowOrigin = ''
  if (typeof origin === 'string') {
    if (
      /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin) ||
      /^(tauri|app|capacitor|ionic|electron):\/\//i.test(origin) ||
      origin === 'null'
    ) {
      allowOrigin = origin
    } else if (exposeLan && /^https?:\/\/(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(origin)) {
      allowOrigin = origin
    }
  }
  return {
    'Content-Type': 'application/json; charset=utf-8',
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Uitune-Token'
  }
}

function isAuthed(req, urlObj) {
  const hdr =
    req.headers['x-uitune-token'] ||
    urlObj?.searchParams?.get('token') ||
    urlObj?.searchParams?.get('__ut')
  return hdr === token
}

function hasLanCookieOrToken(req, urlObj) {
  if (!exposeLan) {
    const remote = req.socket?.remoteAddress || ''
    if (remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') return true
  }
  const remote = req.socket?.remoteAddress || ''
  if (remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') return true
  if (urlObj.searchParams.get('__ut') === token) return true
  const cookie = req.headers.cookie || ''
  return cookie.includes(`__uitune_t=${token}`)
}

// ============================================================================
// Minimal-Diff Source Patcher (Tailwind v3/v4, Scoped CSS, JSX style, Plain CSS)
// ============================================================================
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
  '1px': 'px',
  '2px': '0.5',
  '4px': '1',
  '6px': '1.5',
  '8px': '2',
  '10px': '2.5',
  '12px': '3',
  '14px': '3.5',
  '16px': '4',
  '20px': '5',
  '24px': '6',
  '28px': '7',
  '32px': '8',
  '36px': '9',
  '40px': '10',
  '48px': '12',
  '56px': '14',
  '64px': '16'
}

const TW_FONT_SIZE = {
  '12px': 'text-xs',
  '14px': 'text-sm',
  '16px': 'text-base',
  '18px': 'text-lg',
  '20px': 'text-xl',
  '24px': 'text-2xl',
  '30px': 'text-3xl',
  '36px': 'text-4xl',
  '48px': 'text-5xl'
}

const TW_FONT_WEIGHT = {
  100: 'font-thin',
  200: 'font-extralight',
  300: 'font-light',
  400: 'font-normal',
  500: 'font-medium',
  600: 'font-semibold',
  700: 'font-bold',
  800: 'font-extrabold',
  900: 'font-black'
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
  'letter-spacing',
  'top',
  'right',
  'bottom',
  'left'
])

function normalizeCssValue(raw, prop) {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  if (!LENGTH_PROPS.has(prop)) return s
  return s
    .split(/\s+/)
    .map((tok) => (/^-?\d+(?:\.\d+)?$/.test(tok) ? `${tok}px` : tok))
    .join(' ')
}

function rgbToHexIfPossible(raw, prop = '') {
  const norm = prop ? normalizeCssValue(raw, prop) : String(raw || '').trim()
  const m = norm.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
  if (!m) return norm
  if (m[4] !== undefined && Number(m[4]) < 1) return norm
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

function tailwindTokensFor(prop, rawValue) {
  const val = rgbToHexIfPossible(rawValue, prop)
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
      if (parts[0] === parts[1]) {
        return { removeRe, add: [sy ? `${pfx}-${sy}` : `${pfx}-[${parts[0]}]`] }
      }
      return {
        removeRe,
        add: [
          sy ? `${pfx}y-${sy}` : `${pfx}y-[${parts[0]}]`,
          sx ? `${pfx}x-${sx}` : `${pfx}x-[${parts[1]}]`
        ]
      }
    }
    if (parts.length === 4 && parts[0] === parts[2] && parts[1] === parts[3]) {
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
  if (prop === 'width' || prop === 'height') {
    const pfx = prop === 'width' ? 'w' : 'h'
    const step = TW_PX_SCALE[val]
    const token =
      val === '100%'
        ? `${pfx}-full`
        : val === 'auto'
          ? `${pfx}-auto`
          : step
            ? `${pfx}-${step}`
            : `${pfx}-[${bracketSafe}]`
    return {
      removeRe: new RegExp(
        `^${pfx}-(?:\\d+(?:\\.\\d+)?|px|full|auto|screen|fit|min|max|\\[[^\\]]+\\])$`
      ),
      add: [token]
    }
  }
  if (prop === 'opacity') {
    const pct = Math.round(Number(val) <= 1 ? Number(val) * 100 : Number(val))
    if (!Number.isNaN(pct)) {
      return { removeRe: /^opacity-(?:\d+|\[[^\]]+\])$/, add: [`opacity-${pct}`] }
    }
  }
  if (prop === 'background-color') {
    return {
      removeRe:
        /^bg-(?!gradient|none|clip|origin|repeat|center|cover|contain)[a-z0-9[\]#.,%()-]+$/i,
      add: [`bg-[${bracketSafe}]`]
    }
  }
  if (prop === 'color') {
    return {
      removeRe:
        /^text-(?!(?:xs|sm|base|lg|xl|[2-9]xl|left|center|right|justify|wrap|nowrap|balance|pretty|\[\d+[^\]]*\])$)[a-z0-9[\]#.,%()-]+$/i,
      add: [`text-[${bracketSafe}]`]
    }
  }
  return null
}

function camelCssProp(prop) {
  return prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
}

async function resolvePreferredPath(sources, element) {
  if (element?.sourceFile) {
    let norm = String(element.sourceFile).replace(/\\/g, '/').split(/[?#]/)[0]
    try {
      if (/^https?:\/\//i.test(norm)) norm = new URL(norm).pathname
    } catch {}
    norm = norm.replace(/^\/+/, '')
    let best = ''
    for (const s of sources) {
      if (norm === s.path || norm.endsWith('/' + s.path) || s.path.endsWith('/' + norm)) {
        if (!best || s.path.length > best.length) best = s.path
      }
    }
    if (best) return best
  }
  if (element?.component) {
    const re = new RegExp(`(^|/)${escapeRe(element.component)}\\.(tsx|jsx|vue|svelte)$`, 'i')
    return sources.find((s) => re.test(s.path))?.path || ''
  }
  return ''
}

const TW_HINT_RE =
  /^(?:[a-z0-9-]+:)*(?:!|-)?(?:p[xytrbl]?|m[xytrbl]?|gap|space-[xy]|w|h|size|min-[wh]|max-[wh]|rounded|text|font|leading|tracking|bg|from|via|to|border|ring|outline|shadow|opacity|flex|grid|inline|block|hidden|items|justify|content|self|place|relative|absolute|fixed|sticky|inset|top|right|bottom|left|z|overflow|cursor|select|transition|duration|ease|scale|rotate|translate)(?:$|[-/[])/

const patchJournal = []
let journalSeq = 0

function collectElementSelectors(element) {
  const rawClass = String(element?.className || '')
    .trim()
    .replace(/\s+/g, ' ')
  const selectors = []
  if (element?.id) selectors.push('#' + element.id)
  if (rawClass) {
    for (const cls of rawClass.split(' ')) {
      if (/^[a-zA-Z_-][\w-]*$/.test(cls) && !TW_HINT_RE.test(cls)) selectors.push('.' + cls)
    }
  }
  const ancestors = Array.isArray(element?.ancestors) ? element.ancestors : []
  if (!selectors.length && element?.tag && ancestors.length) {
    const safeTag = String(element.tag).toLowerCase()
    if (/^[a-z][a-z0-9-]*$/.test(safeTag)) {
      for (const anc of ancestors.slice(0, 3)) {
        if (/^[#.][a-zA-Z_-][\w-]*$/.test(anc)) {
          selectors.push(`${anc} ${safeTag}`)
        }
      }
    }
  }
  return selectors
}

function computeDiffSlice(origText, nextText) {
  const a = origText.split('\n')
  const b = nextText.split('\n')
  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  let aEnd = a.length
  let bEnd = b.length
  while (aEnd > prefix && bEnd > prefix && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd--
    bEnd--
  }
  return {
    startLine: prefix + 1,
    origSlice: a.slice(prefix, aEnd).join('\n'),
    curSlice: b.slice(prefix, bEnd).join('\n')
  }
}

function replaceNearest(text, needle, replacement, approxLine) {
  if (!needle) return { ok: false, text }
  const positions = []
  let idx = text.indexOf(needle)
  while (idx !== -1) {
    positions.push(idx)
    idx = text.indexOf(needle, idx + 1)
  }
  if (!positions.length) return { ok: false, text }
  let bestPos = positions[0]
  let bestDist = Math.abs(lineOfOffset(text, bestPos) - (approxLine || 1))
  for (let i = 1; i < positions.length; i++) {
    const dist = Math.abs(lineOfOffset(text, positions[i]) - (approxLine || 1))
    if (dist < bestDist) {
      bestDist = dist
      bestPos = positions[i]
    }
  }
  return {
    ok: true,
    text: text.slice(0, bestPos) + replacement + text.slice(bestPos + needle.length)
  }
}

async function applyQuickPatch(element, tweaks, nextText) {
  const list = await scanFiles(root)
  const sources = []
  for (const item of list) {
    const full = safeTarget(item.path)
    if (!full) continue
    sources.push({ path: item.path, full, text: await readFile(full, 'utf8'), orig: '' })
  }
  for (const s of sources) s.orig = s.text

  const preferredPath = await resolvePreferredPath(sources, element)
  const exactLine = Number(element?.sourceLine) || 0

  const usesTailwind = sources.some(
    (s) =>
      (s.path.endsWith('package.json') && s.text.includes('tailwindcss')) ||
      (s.path.endsWith('.css') && /@tailwind\b|@import\s+["']tailwindcss/i.test(s.text))
  )
  const isTailwindV4 = sources.some(
    (s) =>
      (s.path.endsWith('package.json') &&
        (/@tailwindcss\/vite/.test(s.text) || /"tailwindcss"\s*:\s*"[\^~]?4\./.test(s.text))) ||
      (s.path.endsWith('.css') && /@import\s+["']tailwindcss["']/.test(s.text))
  )
  const markTwImportant = (tok) => {
    const bare = tok.replace(/^!|!$/g, '')
    return isTailwindV4 ? `${bare}!` : `!${bare}`
  }

  const templateFiles = [
    ...sources.filter(
      (s) => s.path === preferredPath && /\.(tsx|jsx|vue|html?|svelte|astro)$/i.test(s.path)
    ),
    ...sources.filter(
      (s) => s.path !== preferredPath && /\.(tsx|jsx|vue|html?|svelte|astro)$/i.test(s.path)
    )
  ]

  let touchedFile = null
  let diffPreview = null
  let patchedSelector = ''
  let cssBeforeRule = ''
  let cssAfterRule = ''
  let cssRuleStartLine = 0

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
        if (file.path === preferredPath) score += 25
        if (exactLine > 0) {
          const dist = Math.abs(lineOfOffset(file.text, m.index) - exactLine)
          if (dist <= 2) score += 60
          else if (dist <= 8) score += 30
        }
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
      return {
        ok: false,
        error: 'Dynamic or repeated text node — cannot uniquely patch text literal.'
      }
    }
    const best = matches[0]
    const safe = nextText.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    best.file.text = best.file.text.slice(0, best.start) + safe + best.file.text.slice(best.end)
    touchedFile = best.file
  }

  // 2) Style tweaks
  if (Array.isArray(tweaks) && tweaks.length > 0) {
    let patchedStyles = false
    const rawClass = String(element?.className || '')
      .trim()
      .replace(/\s+/g, ' ')

    const hasTailwindUtility = rawClass
      .split(' ')
      .some((tok) => Boolean(tok) && TW_HINT_RE.test(tok))

    const styleHolders = [
      ...sources.filter((s) => s.path === preferredPath && /\.(vue|css)$/i.test(s.path)),
      ...sources.filter((s) => s.path !== preferredPath && /\.css$/i.test(s.path))
    ]
    const selectors = collectElementSelectors(element)

    const cssDeclaresProp = (prop) => {
      const propRe = new RegExp(`(^|[;\\s])${escapeRe(prop)}\\s*:`, 'i')
      for (const sel of selectors) {
        const ruleRe = new RegExp(
          `(^|[}\\n>]\\s*)((?:[^{};@/*\\n]+\\s)?${escapeRe(sel)})\\s*\\{([^}]*)\\}`,
          'gm'
        )
        for (const file of styleHolders) {
          for (const m of file.text.matchAll(ruleRe)) {
            if (propRe.test(m[3])) return true
          }
        }
      }
      return false
    }

    const braceDepthAt = (src, idx) => {
      let depth = 0
      let i = 0
      while (i < idx) {
        if (src[i] === '/' && src[i + 1] === '*') {
          const end = src.indexOf('*/', i + 2)
          i = end < 0 ? idx : end + 2
          continue
        }
        if (src[i] === '{') depth++
        else if (src[i] === '}' && depth > 0) depth--
        i++
      }
      return depth
    }

    const tryPatchCssRule = () => {
      for (const sel of selectors) {
        const ruleRe = new RegExp(
          `(^|[}\\n>]\\s*)((?:[^{};@/*\\n]+\\s)?${escapeRe(sel)})\\s*\\{([^}]*)\\}`,
          'gm'
        )
        const allHits = []
        for (const file of styleHolders) {
          for (const m of file.text.matchAll(ruleRe)) {
            const fullStart = m.index + m[1].length
            allHits.push({ file, match: m, depth: braceDepthAt(file.text, fullStart) })
          }
        }
        const topLevelHits = allHits.filter((h) => h.depth === 0)
        const exactTopHits = topLevelHits.filter((h) => h.match[2].trim() === sel)
        const hits =
          allHits.length === 1
            ? allHits
            : topLevelHits.length === 1
              ? topLevelHits
              : exactTopHits.length === 1
                ? exactTopHits
                : []
        if (hits.length === 1) {
          const { file, match } = hits[0]
          let body = match[3]
          const oldBody = body
          for (const tw of tweaks) {
            const cleanAfter = rgbToHexIfPossible(tw.after, tw.prop)
            const propRe = new RegExp(`(^|[;\\s])(${escapeRe(tw.prop)}\\s*:\\s*)([^;\\n}]+)`, 'i')
            if (propRe.test(body)) {
              body = body.replace(propRe, `$1$2${cleanAfter}`)
            } else {
              const indent = body.includes('\n') ? '\n  ' : ' '
              body =
                body.trimEnd() +
                `${body.trim().endsWith(';') || !body.trim() ? '' : ';'}${indent}${tw.prop}: ${cleanAfter}; `
            }
          }
          const fullStart = match.index + match[1].length
          const fullEnd = match.index + match[0].length
          cssBeforeRule = `${match[2]} {${oldBody}}`
          cssAfterRule = `${match[2]} {${body}}`
          cssRuleStartLine = lineOfOffset(file.orig, fullStart)
          patchedSelector = sel
          file.text = file.text.slice(0, fullStart) + cssAfterRule + file.text.slice(fullEnd)
          touchedFile = file
          patchedStyles = true
          diffPreview = {
            before: `${match[2]} {${oldBody.trim()}}`,
            after: `${match[2]} {${body.trim()}}`
          }
          return true
        }
      }
      return false
    }

    // In hybrid Tailwind + traditional CSS projects, if an element carries custom semantic CSS
    // classes (or ancestor-scoped tag rules like `.device h2`) with no Tailwind utilities, patch
    // its unique stylesheet rule directly first so unlayered CSS rules do not override Tailwind.
    if ((!hasTailwindUtility && selectors.length) || (!usesTailwind && selectors.length)) {
      tryPatchCssRule()
    }

    // 2a) Tailwind CSS (existing className/class/cn()/template-literal, OR adding className to an exact-line tag!)
    if (!patchedStyles && usesTailwind && element?.tag) {
      const wanted = rawClass ? rawClass.split(' ') : []
      const runtimeSet = new Set(wanted)
      const attrRe = /\b(className|class)\s*=\s*(["'])([^"']*)\2/g
      const tplRe = /\b(className|class)\s*=\s*\{\s*`([^`$\\]+)(?=\$\{|`)/g
      const helperRe =
        /\bclassName\s*=\s*\{\s*(cn|clsx|twMerge|cx)\s*\(\s*(["'])([^"'\\]+)\2(?=\s*[,)])/g
      const candidates = []

      const scoreMatch = (file, from, to, base) => {
        let s = base
        if (file.path === preferredPath) s += 20
        const nearby = file.text.slice(
          Math.max(0, from - 120),
          Math.min(file.text.length, to + 160)
        )
        if (new RegExp(`<${escapeRe(element.tag)}\\b`, 'i').test(nearby)) s += 20
        if (element.text && nearby.includes(element.text)) s += 20
        if (exactLine > 0) {
          const dist = Math.abs(lineOfOffset(file.text, from) - exactLine)
          if (dist === 0) s += 80
          else if (dist <= 3) s += 45
          else if (dist <= 8) s += 15
        }
        return s
      }

      if (rawClass) {
        for (const file of templateFiles) {
          for (const m of file.text.matchAll(attrRe)) {
            const val = m[3]
            const norm = val.trim().replace(/\s+/g, ' ')
            const toks = norm ? norm.split(' ').filter(Boolean) : []
            let base = norm === rawClass ? 100 : 0
            if (!base && toks.length) {
              const set = new Set(toks)
              if (wanted.every((t) => set.has(t))) base = 70
              else if (toks.every((t) => runtimeSet.has(t))) base = 65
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
          for (const m of file.text.matchAll(tplRe)) {
            const val = m[2]
            const norm = val.trim().replace(/\s+/g, ' ')
            const toks = norm ? norm.split(' ').filter(Boolean) : []
            const base = toks.length && toks.every((t) => runtimeSet.has(t)) ? 72 : 0
            if (!base) continue
            const tickIdx = m[0].indexOf('`')
            const valStart = m.index + tickIdx + 1
            const trailingSpace = /\s+$/.exec(val)?.[0] || ''
            candidates.push({
              file,
              valStart,
              valEnd: valStart + val.length - trailingSpace.length,
              val: val.slice(0, val.length - trailingSpace.length),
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
      } else if (preferredPath && exactLine > 0) {
        // Element has no class yet, but Vite stamp / _debugStack gave exact file:line!
        const file = templateFiles.find((f) => f.path === preferredPath)
        if (file) {
          const lines = file.text.split('\n')
          if (exactLine <= lines.length) {
            let lineStart = 0
            for (let i = 0; i < exactLine - 1; i++) lineStart += lines[i].length + 1
            const tagRe = new RegExp(`<${escapeRe(element.tag)}\\b`)
            const m = tagRe.exec(lines[exactLine - 1])
            if (m) {
              const insertPos = lineStart + m.index + m[0].length
              const attrName = /\.(tsx|jsx)$/i.test(file.path) ? 'className' : 'class'
              let tokens = []
              let allMapped = true
              for (const tw of tweaks) {
                const mapped = tailwindTokensFor(tw.prop, tw.after)
                if (!mapped) {
                  allMapped = false
                  break
                }
                const needImportant = selectors.length > 0 && cssDeclaresProp(tw.prop)
                tokens.push(...mapped.add.map((t) => (needImportant ? markTwImportant(t) : t)))
              }
              if (allMapped && tokens.length) {
                const added = ` ${attrName}="${tokens.join(' ')}"`
                file.text = file.text.slice(0, insertPos) + added + file.text.slice(insertPos)
                touchedFile = file
                patchedStyles = true
                diffPreview = { before: `<${element.tag}>`, after: `<${element.tag}${added}>` }
              }
            }
          }
        }
      }

      candidates.sort((a, b) => b.score - a.score)
      if (
        !patchedStyles &&
        (candidates.length === 1 ||
          (candidates.length > 1 && candidates[0].score > candidates[1].score))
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
          const needImportant = selectors.length > 0 && cssDeclaresProp(tw.prop)
          tokens = tokens.filter((tok) => !mapped.removeRe.test(tok.replace(/^!|!$/g, '')))
          tokens.push(...mapped.add.map((t) => (needImportant ? markTwImportant(t) : t)))
        }
        if (allMapped) {
          const nextClass = tokens.join(' ')
          best.file.text =
            best.file.text.slice(0, best.valStart) + nextClass + best.file.text.slice(best.valEnd)
          touchedFile = best.file
          patchedStyles = true
          diffPreview = { before: best.val, after: nextClass }
        }
      }
    }

    // 2b) Vue <style scoped> or unique CSS rule in .css / .vue files
    if (!patchedStyles) {
      tryPatchCssRule()
    }

    // 2c) JSX `style={{ ... }}` inline style fallback
    if (!patchedStyles && element?.tag) {
      const jsxFiles = templateFiles.filter((f) => /\.[cm]?[jt]sx$/i.test(f.path))
      const styleRe = /\bstyle\s*=\s*\{\{([\s\S]*?)\}\}/g
      const hits = []
      for (const file of jsxFiles) {
        for (const m of file.text.matchAll(styleRe)) {
          const beforeTag = file.text.slice(Math.max(0, m.index - 160), m.index)
          if (!new RegExp(`<${escapeRe(element.tag)}\\b[^>]*$`, 'i').test(beforeTag)) continue
          let score = 20
          if (file.path === preferredPath) score += 25
          if (exactLine > 0 && Math.abs(lineOfOffset(file.text, m.index) - exactLine) <= 4)
            score += 50
          if (
            element.text &&
            file.text.slice(m.index, m.index + m[0].length + 120).includes(element.text)
          )
            score += 25
          hits.push({ file, match: m, score })
        }
      }
      hits.sort((a, b) => b.score - a.score)
      if (hits.length === 1 || (hits.length > 1 && hits[0].score > hits[1].score)) {
        const { file, match } = hits[0]
        let inner = match[1]
        for (const tw of tweaks) {
          const camel = camelCssProp(tw.prop)
          const cleanAfter = rgbToHexIfPossible(tw.after, tw.prop)
          const propRe = new RegExp(`(\\b${escapeRe(camel)}\\s*:\\s*)(?:"[^"]*"|'[^']*'|[^,}]+)`)
          if (propRe.test(inner)) {
            inner = inner.replace(propRe, `$1${JSON.stringify(cleanAfter)}`)
          } else {
            inner =
              inner.trimEnd() +
              `${inner.trim() ? ', ' : ' '}${camel}: ${JSON.stringify(cleanAfter)} `
          }
        }
        const replacement = `style={{${inner}}}`
        file.text =
          file.text.slice(0, match.index) +
          replacement +
          file.text.slice(match.index + match[0].length)
        touchedFile = file
        patchedStyles = true
        diffPreview = { before: match[0], after: replacement }
      }
    }

    // 2d) Exact-line JSX / HTML `style` injection fallback when `sourceFile:sourceLine` is stamped
    // (guarantees live HMR even on shared multi-instance CSS classes or dynamic `cva` components!)
    if (!patchedStyles && preferredPath && exactLine > 0 && element?.tag) {
      const file = templateFiles.find((f) => f.path === preferredPath)
      if (file) {
        const lines = file.text.split('\n')
        if (exactLine <= lines.length) {
          let lineStart = 0
          for (let i = 0; i < exactLine - 1; i++) lineStart += lines[i].length + 1
          const windowSlice = file.text.slice(
            lineStart,
            Math.min(file.text.length, lineStart + 600)
          )
          const openTagRe = new RegExp(`<${escapeRe(element.tag)}\\b`)
          const tm = openTagRe.exec(windowSlice)
          if (tm) {
            const tagAbsStart = lineStart + tm.index
            const insertAfterName = tagAbsStart + tm[0].length
            // Scan forward to end of opening tag `>` (accounting for `{...}` expressions)
            let depth = 0
            let quote = ''
            let tagAbsEnd = -1
            for (let k = insertAfterName; k < Math.min(file.text.length, tagAbsStart + 900); k++) {
              const ch = file.text[k]
              if (quote) {
                if (ch === '\\') k++
                else if (ch === quote) quote = ''
              } else if (ch === '"' || ch === "'" || ch === '`') {
                quote = ch
              } else if (ch === '{') {
                depth++
              } else if (ch === '}') {
                if (depth > 0) depth--
              } else if (ch === '>' && depth === 0) {
                tagAbsEnd = k
                break
              }
            }
            if (tagAbsEnd > insertAfterName) {
              const tagSrc = file.text.slice(tagAbsStart, tagAbsEnd + 1)
              const isJsx = /\.[cm]?[jt]sx$/i.test(file.path)
              if (isJsx && !/\bstyle\s*=/.test(tagSrc)) {
                const pairs = tweaks.map(
                  (tw) =>
                    `${camelCssProp(tw.prop)}: ${JSON.stringify(rgbToHexIfPossible(tw.after, tw.prop))}`
                )
                const added = ` style={{ ${pairs.join(', ')} }}`
                file.text =
                  file.text.slice(0, insertAfterName) + added + file.text.slice(insertAfterName)
                touchedFile = file
                patchedStyles = true
                diffPreview = { before: `<${element.tag}>`, after: `<${element.tag}${added}>` }
              } else if (!isJsx && !/\bstyle\s*=/.test(tagSrc)) {
                const pairs = tweaks.map(
                  (tw) => `${tw.prop}: ${rgbToHexIfPossible(tw.after, tw.prop)}`
                )
                const added = ` style="${pairs.join('; ')}"`
                file.text =
                  file.text.slice(0, insertAfterName) + added + file.text.slice(insertAfterName)
                touchedFile = file
                patchedStyles = true
                diffPreview = { before: `<${element.tag}>`, after: `<${element.tag}${added}>` }
              }
            }
          }
        }
      }
    }

    if (!patchedStyles) {
      return {
        ok: false,
        error: 'Dynamic or shared styling — could not resolve a unique static style target.'
      }
    }
  }

  if (!touchedFile) {
    return { ok: false, error: 'No matching source change produced' }
  }
  if (touchedFile.text === touchedFile.orig) {
    return { ok: true, path: touchedFile.path, alreadySynced: true, diff: diffPreview }
  }

  await writeFile(touchedFile.full, touchedFile.text, 'utf8')
  const slice =
    patchedSelector && cssBeforeRule && cssAfterRule
      ? { startLine: cssRuleStartLine, origSlice: cssBeforeRule, curSlice: cssAfterRule }
      : computeDiffSlice(touchedFile.orig, touchedFile.text)
  patchJournal.push({
    id: ++journalSeq,
    path: touchedFile.path,
    full: touchedFile.full,
    selector: patchedSelector,
    sourceFile: preferredPath || touchedFile.path,
    sourceLine: exactLine,
    tag: String(element?.tag || '').toLowerCase(),
    idAttr: element?.id || '',
    startLine: slice.startLine,
    origSlice: slice.origSlice,
    curSlice: slice.curSlice
  })
  return { ok: true, path: touchedFile.path, diff: diffPreview }
}

async function resetElementPatches(element) {
  const list = await scanFiles(root)
  const sources = list.map((item) => ({ path: item.path }))
  const preferredPath = await resolvePreferredPath(sources, element)
  const exactLine = Number(element?.sourceLine) || 0
  const selectors = collectElementSelectors(element)
  const tag = String(element?.tag || '').toLowerCase()
  const idAttr = element?.id || ''
  const lastSyncedPath = String(element?.lastSyncedPath || '')

  const matchesEntry = (entry) => {
    if (entry.selector && selectors.includes(entry.selector)) return true
    if (
      preferredPath &&
      entry.sourceFile === preferredPath &&
      (exactLine > 0
        ? entry.sourceLine === exactLine
        : (!entry.tag || entry.tag === tag) && (!entry.idAttr || entry.idAttr === idAttr))
    ) {
      return true
    }
    if (
      lastSyncedPath &&
      entry.path === lastSyncedPath &&
      (exactLine > 0 && entry.sourceLine > 0 ? entry.sourceLine === exactLine : true)
    ) {
      return true
    }
    return false
  }

  const matchedIds = new Set()
  const toUndo = []
  for (let i = patchJournal.length - 1; i >= 0; i--) {
    if (matchesEntry(patchJournal[i])) toUndo.push(patchJournal[i])
  }
  if (!toUndo.length) {
    return { ok: true, reset: false, undoneCount: 0, paths: [] }
  }

  const fileTexts = new Map()
  const modifiedFiles = new Map()
  const touchedPaths = new Set()
  let undoneCount = 0

  for (const entry of toUndo) {
    if (!fileTexts.has(entry.full)) {
      const disk = await readFile(entry.full, 'utf8').catch(() => null)
      if (disk === null) continue
      fileTexts.set(entry.full, disk)
    }
    const curText = fileTexts.get(entry.full)
    const replaced = replaceNearest(curText, entry.curSlice, entry.origSlice, entry.startLine)
    if (replaced.ok) {
      fileTexts.set(entry.full, replaced.text)
      modifiedFiles.set(entry.full, replaced.text)
      touchedPaths.add(entry.path)
      matchedIds.add(entry.id)
      undoneCount++
    }
  }

  for (const [full, nextText] of modifiedFiles.entries()) {
    await writeFile(full, nextText, 'utf8')
  }

  for (let i = patchJournal.length - 1; i >= 0; i--) {
    if (matchedIds.has(patchJournal[i].id)) patchJournal.splice(i, 1)
  }

  return { ok: true, reset: undoneCount > 0, undoneCount, paths: [...touchedPaths] }
}

// ============================================================================
// RFC 6455 WebSocket Hub (`/__uitune_ws`) + Raw TCP Upstream HMR Proxy
// ============================================================================
const wsClients = new Set()

function encodeWsTextFrame(str) {
  const payload = Buffer.from(str, 'utf8')
  const len = payload.length
  let header
  if (len < 126) {
    header = Buffer.from([0x81, len])
  } else if (len < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x81
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x81
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }
  return Buffer.concat([header, payload])
}

function broadcastWs(payload, excludeSocket = null) {
  const frame = encodeWsTextFrame(JSON.stringify(payload))
  for (const sock of wsClients) {
    if (sock !== excludeSocket && !sock.destroyed) {
      try {
        sock.write(frame)
      } catch {}
    }
  }
}

function emitDeviceList() {
  const devices = []
  for (const info of connectedDevices.values()) devices.push(info)
  broadcastWs({ type: 'devices', devices })
}

function attachUituneWs(req, socket, head) {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (!isAuthed(req, url)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
    socket.destroy()
    return
  }
  const key = req.headers['sec-websocket-key']
  if (!key) {
    socket.destroy()
    return
  }
  const accept = createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  )
  socket.setNoDelay(true)
  wsClients.add(socket)
  const clientId = 'd' + ++clientSeq
  const kind = url.searchParams.get('kind') || 'web'
  connectedDevices.set(socket, {
    id: clientId,
    kind,
    route: url.searchParams.get('route') || '/'
  })
  emitDeviceList()

  // Send current selection state immediately on join so Remote Panel syncs right away
  if (latestSelection) {
    try {
      socket.write(
        encodeWsTextFrame(JSON.stringify({ type: 'selection', selection: latestSelection }))
      )
    } catch {}
  }

  let buf = Buffer.from(head || [])
  const onChunk = (chunk) => {
    buf = Buffer.concat([buf, chunk])
    while (buf.length >= 2) {
      const first = buf[0]
      const second = buf[1]
      const opcode = first & 0x0f
      const masked = Boolean(second & 0x80)
      let len = second & 0x7f
      let offset = 2
      if (len === 126) {
        if (buf.length < 4) return
        len = buf.readUInt16BE(2)
        offset = 4
      } else if (len === 127) {
        if (buf.length < 10) return
        len = Number(buf.readBigUInt64BE(2))
        offset = 10
      }
      const maskLen = masked ? 4 : 0
      if (buf.length < offset + maskLen + len) return
      const mask = masked ? buf.subarray(offset, offset + 4) : null
      const data = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + len))
      buf = buf.subarray(offset + maskLen + len)

      if (opcode === 0x08) {
        socket.end()
        return
      }
      if (opcode === 0x09) {
        // Ping -> Pong
        const pong = Buffer.concat([Buffer.from([0x8a, data.length]), data])
        socket.write(pong)
        continue
      }
      if (opcode === 0x01) {
        if (mask) {
          for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3]
        }
        try {
          const msg = JSON.parse(data.toString('utf8'))
          handleWsMessage(socket, msg)
        } catch {}
      }
    }
  }

  if (buf.length > 0) onChunk(Buffer.alloc(0))
  socket.on('data', onChunk)
  const cleanup = () => {
    wsClients.delete(socket)
    connectedDevices.delete(socket)
    emitDeviceList()
  }
  socket.on('close', cleanup)
  socket.on('error', cleanup)
}

function handleWsMessage(socket, msg) {
  if (!msg || typeof msg !== 'object') return
  const dev = connectedDevices.get(socket)
  if (msg.type === 'hello' && dev) {
    dev.kind = msg.kind || dev.kind
    dev.label = msg.label || dev.kind
    dev.route = msg.route || dev.route
    emitDeviceList()
    return
  }
  if (msg.type === 'selection') {
    latestSelection = {
      updatedAt: new Date().toISOString(),
      deviceId: dev?.id || '',
      deviceKind: dev?.kind || 'web',
      route: typeof msg.route === 'string' ? msg.route : '/',
      element: msg.element || null,
      tweaks: Array.isArray(msg.tweaks) ? msg.tweaks : [],
      nextText: msg.nextText,
      note: typeof msg.note === 'string' ? msg.note : ''
    }
    broadcastWs({ type: 'selection', selection: latestSelection }, socket)
    return
  }
}

function tunnelUpstreamWs(req, socket, head) {
  if (!targetParsed) {
    socket.destroy()
    return
  }
  const upPort = Number(targetParsed.port) || (targetParsed.protocol === 'https:' ? 443 : 80)
  const upHost = targetParsed.hostname
  const upstream = netConnect(upPort, upHost, () => {
    const reqLines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`]
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i]
      const v = req.rawHeaders[i + 1]
      if (k.toLowerCase() === 'host') {
        reqLines.push(`Host: ${targetParsed.host}`)
      } else if (k.toLowerCase() === 'origin') {
        reqLines.push(`Origin: ${targetOrigin}`)
      } else {
        reqLines.push(`${k}: ${v}`)
      }
    }
    reqLines.push('', '')
    upstream.write(reqLines.join('\r\n'))
    if (head && head.length) upstream.write(head)
    socket.pipe(upstream)
    upstream.pipe(socket)
  })
  upstream.on('error', () => socket.destroy())
  socket.on('error', () => upstream.destroy())
}

// ============================================================================
// HTTP Proxy & API Endpoints
// ============================================================================
function buildHudBootConfig() {
  const mobileUrl =
    lanIp && exposeLan ? `http://${lanIp}:${actualPort}/?__ut=${encodeURIComponent(token)}` : ''
  return {
    bridgeUrl: '',
    token,
    mobileUrl,
    project: basename(root)
  }
}

function injectOverlayHtml(html) {
  const boot = `<script>window.__UITUNE__=${JSON.stringify(buildHudBootConfig())};</script>`
  const inject = `${boot}<script src="/__uitune.js" defer></script>`
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, (m) => inject + m)
  if (/<body\b[^>]*>/i.test(html)) return html.replace(/<body\b[^>]*>/i, (m) => m + inject)
  return inject + html
}

async function proxyDevServer(req, res, url) {
  // Strip __ut query param on initial mobile QR scan and set HttpOnly session cookie
  const setLanCookie =
    exposeLan && url.searchParams.get('__ut') === token
      ? `__uitune_t=${token}; Path=/; SameSite=Lax`
      : ''

  const cleanSearch = new URLSearchParams(url.searchParams)
  cleanSearch.delete('__ut')
  const qs = cleanSearch.toString()
  const upstreamUrl = new URL(url.pathname + (qs ? '?' + qs : ''), targetOrigin)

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
  const cookies = upstream.headers.getSetCookie?.() || []
  const allCookies = setLanCookie ? [...cookies, setLanCookie] : cookies
  if (allCookies.length) outHeaders['set-cookie'] = allCookies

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
  const routePath = url.pathname.startsWith('/__uitune/')
    ? url.pathname.slice('/__uitune'.length)
    : url.pathname
  try {
    // Dev SDK client script (`/__uitune.js`) for Vite, Next.js, Electron, Tauri & LAN Mobile
    if (req.method === 'GET' && url.pathname === '/__uitune.js') {
      const overlayCode = await readFile(overlayClientPath, 'utf8')
      const remoteAddr = (req.socket?.remoteAddress || '').replace(/^::ffff:/, '')
      const isLoopback = remoteAddr === '127.0.0.1' || remoteAddr === '::1'
      const isPrivateLan =
        exposeLan &&
        /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
          remoteAddr
        )
      const hostHdr = req.headers.host || `127.0.0.1:${actualPort}`
      const autoCfg =
        isLoopback || isPrivateLan || isAuthed(req, url)
          ? `if(!window.__UITUNE__||!window.__UITUNE__.token){window.__UITUNE__=Object.assign({bridgeUrl:${JSON.stringify(`http://${hostHdr}`)},token:${JSON.stringify(token)},mobileUrl:${JSON.stringify(lanIp && exposeLan ? `http://${lanIp}:${actualPort}/?__ut=${encodeURIComponent(token)}` : '')},project:${JSON.stringify(basename(root))}},window.__UITUNE__||{});}\n`
          : ''
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      res.end(autoCfg + overlayCode)
      return
    }

    if (req.method === 'GET' && routePath === '/health') {
      const files = await scanFiles(root)
      const authed = isAuthed(req, url)
      return send(200, {
        ok: true,
        project: basename(root),
        port: actualPort,
        ...(authed ? { root, lanIp, exposeLan } : {}),
        targetUrl: targetOrigin,
        filesCount: files.length,
        devices: [...connectedDevices.values()]
      })
    }

    if (routePath === '/selection') {
      if (!isAuthed(req, url)) return send(401, { error: 'Missing or invalid token' })
      if (req.method === 'GET') {
        return send(200, { ok: true, selection: latestSelection })
      }
      if (req.method === 'POST') {
        const body = await readJson(req)
        latestSelection = {
          updatedAt: new Date().toISOString(),
          deviceKind: body.deviceKind || 'web',
          route: typeof body.route === 'string' ? body.route : '/',
          element: body.element || null,
          tweaks: Array.isArray(body.tweaks) ? body.tweaks : [],
          nextText: body.nextText,
          note: typeof body.note === 'string' ? body.note : ''
        }
        broadcastWs({ type: 'selection', selection: latestSelection })
        return send(200, { ok: true })
      }
    }

    if (req.method === 'POST' && routePath === '/quick-patch') {
      if (!isAuthed(req, url)) return send(401, { error: 'Missing or invalid token' })
      const { element, tweaks, nextText } = await readJson(req)
      const result = await applyQuickPatch(element, tweaks, nextText)
      if (result.ok) {
        broadcastWs({ type: 'applied', path: result.path, diff: result.diff })
      }
      return send(result.ok ? 200 : 422, result)
    }

    if (req.method === 'POST' && routePath === '/reset') {
      if (!isAuthed(req, url)) return send(401, { error: 'Missing or invalid token' })
      const { element } = await readJson(req)
      const result = await resetElementPatches(element)
      if (result.reset) {
        broadcastWs({ type: 'reset', paths: result.paths })
      }
      return send(200, result)
    }

    if (req.method === 'GET' && routePath === '/files') {
      if (!isAuthed(req, url)) return send(401, { error: 'Unauthorized' })
      const files = await scanFiles(root)
      return send(200, { files })
    }

    if (req.method === 'POST' && routePath === '/write') {
      if (!isAuthed(req, url)) return send(401, { error: 'Unauthorized' })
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
              return send(500, { error: `Failed to inspect ${item.path}` })
            }
          }
          verified.push({ path: item.path, full, next: item.next, created: true, prevText: '' })
        } else {
          if (typeof item.expected !== 'string') {
            return send(400, { error: 'Missing expected baseline: ' + String(item.path) })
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
        return send(409, { error: 'Conflict on disk', conflicts })
      }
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
      }
      return send(200, { ok: true, written: verified.map((v) => v.path) })
    }

    if (targetOrigin) {
      if (exposeLan && !hasLanCookieOrToken(req, url)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Scan the QR code in your uitune terminal to access this LAN preview.')
        return
      }
      return await proxyDevServer(req, res, url)
    }

    return send(404, { error: 'Not found' })
  } catch (err) {
    return send(500, { error: err instanceof Error ? err.message : String(err) })
  }
})

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (url.pathname === '/__uitune_ws') {
    attachUituneWs(req, socket, head)
  } else {
    tunnelUpstreamWs(req, socket, head)
  }
})

const sessionHash = createHash('sha256').update(realRoot).digest('hex').slice(0, 16)
const sessionPath = join(tmpdir(), `uitune-session-${sessionHash}.json`)

async function cleanupSession() {
  try {
    const raw = await readFile(sessionPath, 'utf8')
    if (JSON.parse(raw)?.pid === process.pid) {
      await unlink(sessionPath)
    }
  } catch {}
}

process.on('SIGINT', async () => {
  await cleanupSession()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await cleanupSession()
  process.exit(0)
})

server.listen(port, bindHost, async () => {
  const addr = server.address()
  actualPort = typeof addr === 'object' && addr ? addr.port : port
  const localUrl = `http://127.0.0.1:${actualPort}`
  const lanUrl =
    exposeLan && lanIp ? `http://${lanIp}:${actualPort}/?__ut=${encodeURIComponent(token)}` : ''
  try {
    await writeFile(
      sessionPath,
      JSON.stringify({
        url: localUrl,
        lanUrl,
        token,
        root: realRoot,
        targetUrl: targetOrigin,
        pid: process.pid
      }),
      { encoding: 'utf8', mode: 0o600 }
    )
  } catch {}
  console.log(
    JSON.stringify({
      ready: true,
      port: actualPort,
      url: localUrl,
      lanIp,
      lanUrl,
      project: basename(root),
      targetUrl: targetOrigin,
      token
    })
  )
})
