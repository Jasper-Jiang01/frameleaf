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
import {
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
  writeFile
} from 'node:fs/promises'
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
const uiSourceExt = /\.(vue|html?|css|scss|sass|less|[cm]?[jt]sx|svelte|astro)$/i

let writeChain = Promise.resolve()
let atomicSeq = 0
let nextViteWrite = 0

function withWriteLock(task) {
  // Vite's fs.watch backend coalesces change events for 50ms and removes
  // for 100ms. A queued edit can otherwise hit disk but never trigger HMR.
  // Wait before reading the next transaction, never between files in a batch.
  const run = writeChain.then(async () => {
    const remaining = nextViteWrite - performance.now()
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
    return task()
  })
  writeChain = run.catch(() => {})
  return run
}

async function writeFileAtomic(fullPath, content) {
  const tmpPath = `${fullPath}.uitune-${process.pid}-${++atomicSeq}.tmp`
  await writeFile(tmpPath, content, 'utf8')
  try {
    await rename(tmpPath, fullPath)
    if (process.env.UITUNE_VITE_HMR === '1') nextViteWrite = performance.now() + 120
  } catch (err) {
    await unlink(tmpPath).catch(() => {})
    throw err
  }
}

async function scanFiles(dir, list = [], extFilter = textExt, limit = 1200) {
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
      await scanFiles(full, list, extFilter, limit)
    } else if (entry.isFile() && !skipExt.test(entry.name) && extFilter.test(entry.name)) {
      const info = await stat(full).catch(() => null)
      if (!info || info.size > 2 * 1024 * 1024) continue
      const rel = relative(root, full).split(sep).join('/')
      list.push({ path: rel, size: info.size })
    }
    if (list.length >= limit) break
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

async function safeRealTarget(relPath) {
  const full = safeTarget(relPath)
  if (!full) return null
  try {
    const resolved = await realpath(full)
    if (resolved !== realRoot && !resolved.startsWith(realRoot + sep)) return null
    return full
  } catch {
    try {
      const parentReal = await realpath(dirname(full))
      if (parentReal !== realRoot && !parentReal.startsWith(realRoot + sep)) return null
      return full
    } catch {
      return null
    }
  }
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

function colOfOffset(text, offset) {
  const prevNl = text.lastIndexOf('\n', offset - 1)
  return offset - (prevNl + 1) + 1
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

function normalizeSourceRelCandidate(rawSource) {
  if (!rawSource || typeof rawSource !== 'string') return ''
  let norm = rawSource.replace(/\\/g, '/').split(/[?#]/)[0]
  try {
    if (/^(https?|file):\/\//i.test(norm)) {
      norm = decodeURIComponent(new URL(norm).pathname)
    }
  } catch {}
  const fsIdx = norm.indexOf('/@fs/')
  if (fsIdx >= 0) norm = norm.slice(fsIdx + 4)
  const normRealRoot = realRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  const normRoot = root.replace(/\\/g, '/').replace(/\/+$/, '')
  if (norm.startsWith(normRealRoot + '/')) {
    norm = norm.slice(normRealRoot.length + 1)
  } else if (norm.startsWith(normRoot + '/')) {
    norm = norm.slice(normRoot.length + 1)
  } else if (norm.startsWith(normRealRoot.replace(/^\/+/, '') + '/')) {
    norm = norm.slice(normRealRoot.replace(/^\/+/, '').length + 1)
  } else if (norm.startsWith(normRoot.replace(/^\/+/, '') + '/')) {
    norm = norm.slice(normRoot.replace(/^\/+/, '').length + 1)
  }
  return norm.replace(/^\/+/, '')
}

let cachedPkgTw = { mtimeMs: -1, hasTw: false, isV4: false }
async function detectPkgTailwind() {
  const pkgFull = safeTarget('package.json')
  if (!pkgFull) return { hasTw: false, isV4: false }
  const info = await stat(pkgFull).catch(() => null)
  if (!info) return { hasTw: false, isV4: false }
  if (info.mtimeMs === cachedPkgTw.mtimeMs) return cachedPkgTw
  const text = await readFile(pkgFull, 'utf8').catch(() => '')
  const hasTw = text.includes('tailwindcss')
  const isV4 = /@tailwindcss\/vite/.test(text) || /"tailwindcss"\s*:\s*"[\^~]?4\./.test(text)
  cachedPkgTw = { mtimeMs: info.mtimeMs, hasTw, isV4 }
  return cachedPkgTw
}

// Fast-path source loader: reads known `element.sourceFile` directly in O(1) without scanning
// 1,200 unrelated `.ts` files, and loads UI stylesheets (`.css`) separately so large workspaces
// never starve target resolution.
async function loadSourcesForElement(element) {
  const byPath = new Map()
  const addFile = async (relPath) => {
    if (!relPath || byPath.has(relPath)) return byPath.get(relPath) || null
    const full = await safeRealTarget(relPath)
    if (!full) return null
    const info = await stat(full).catch(() => null)
    if (!info || !info.isFile() || info.size > 2 * 1024 * 1024) return null
    const text = await readFile(full, 'utf8').catch(() => null)
    if (text === null) return null
    const entry = { path: relPath, full, text, orig: text }
    byPath.set(relPath, entry)
    return entry
  }

  let preferredPath = ''
  let authoritativeSource = false
  const normCandidate = normalizeSourceRelCandidate(element?.sourceFile)

  const stamped = element?.sourceLine && element?.sourceExact !== false
  if (normCandidate) {
    const direct = await addFile(normCandidate)
    if (direct) {
      preferredPath = direct.path
      authoritativeSource = true
    } else if (!stamped) {
      const uiList = await scanFiles(root, [], uiSourceExt, 4000)
      const matches = uiList.filter(
        (s) => normCandidate.endsWith('/' + s.path) || s.path.endsWith('/' + normCandidate)
      )
      if (matches.length === 1) {
        const best = matches[0].path
        const loaded = await addFile(best)
        if (loaded) {
          preferredPath = loaded.path
          authoritativeSource = true
        }
      }
    }
  }

  if (!preferredPath && !(stamped && normCandidate)) {
    const uiList = await scanFiles(root, [], /\.(vue|html?|[cm]?[jt]sx|svelte|astro)$/i, 1500)
    if (element?.component) {
      const re = new RegExp(`(^|/)${escapeRe(element.component)}\\.(tsx|jsx|vue|svelte)$`, 'i')
      const found = uiList.find((s) => re.test(s.path))
      if (found) {
        const loaded = await addFile(found.path)
        if (loaded) preferredPath = loaded.path
      }
    }
    if (!preferredPath) {
      for (const item of uiList) {
        await addFile(item.path)
      }
    }
  }

  return {
    byPath,
    async loadCss(hints) {
      if (hints && hints.every((h) => h.path)) {
        for (const path of new Set(hints.map((h) => h.path))) {
          if (/\.css$/i.test(path)) await addFile(path)
        }
      } else {
        for (const item of await scanFiles(root, [], /\.css$/i, 800)) await addFile(item.path)
      }
    },
    preferredPath,
    authoritativeSource
  }
}

async function resolvePreferredPath(sources, element) {
  const norm = normalizeSourceRelCandidate(element?.sourceFile)
  if (norm) {
    let best = ''
    for (const s of sources) {
      if (norm === s.path || norm.endsWith('/' + s.path) || s.path.endsWith('/' + norm)) {
        if (!best || s.path.length > best.length) best = s.path
      }
    }
    if (best) return best
    const directFull = await safeRealTarget(norm)
    if (directFull) {
      const info = await stat(directFull).catch(() => null)
      if (info?.isFile()) return norm
    }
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
  if (!positions.length) return { ok: false, conflict: true, text }
  let bestPos = positions[0]
  let bestDist = Math.abs(lineOfOffset(text, bestPos) - (approxLine || 1))
  let tied = false
  for (let i = 1; i < positions.length; i++) {
    const dist = Math.abs(lineOfOffset(text, positions[i]) - (approxLine || 1))
    if (dist < bestDist) {
      bestDist = dist
      bestPos = positions[i]
      tied = false
    } else if (dist === bestDist) {
      tied = true
    }
  }
  if (tied) return { ok: false, ambiguous: true, text }
  return {
    ok: true,
    text: text.slice(0, bestPos) + replacement + text.slice(bestPos + needle.length)
  }
}

// Parse all `<tag ...>` opening tags within `[rangeStart, rangeEnd]` (balancing quotes & `{...}`),
// capturing start line/col, static/dynamic `id`, `class`/`className`, and direct inner text.
function parseOpeningTagsInRange(src, tag, rangeStart = 0, rangeEnd = src.length) {
  const results = []
  const tagRe = new RegExp(`<(${escapeRe(tag)})(?=\\s|/?>)`, 'gi')
  tagRe.lastIndex = rangeStart
  let m
  while ((m = tagRe.exec(src)) !== null) {
    if (m.index >= rangeEnd) break
    // Ignore closing tags `</tag` or member properties
    if (m.index > 0 && /[.\w:/]/.test(src[m.index - 1])) continue
    const tagStart = m.index
    const insertPos = tagStart + 1 + m[1].length
    let depth = 0
    let quote = ''
    let tagEnd = -1
    const stylePositions = []
    for (let k = insertPos; k < Math.min(src.length, tagStart + 1600); k++) {
      const ch = src[k]
      if (quote) {
        if (ch === '\\') k++
        else if (ch === quote) quote = ''
      } else if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch
      } else if (
        !depth &&
        ch === 's' &&
        /\s/.test(src[k - 1]) &&
        /^style\s*=/.test(src.slice(k, k + 32))
      ) {
        stylePositions.push(k)
      } else if (ch === '{') {
        depth++
      } else if (ch === '}') {
        if (depth > 0) depth--
      } else if (ch === '>' && depth === 0) {
        tagEnd = k
        break
      }
    }
    if (tagEnd < insertPos) continue
    const attrSlice = src.slice(insertPos, tagEnd)
    const selfClosing = src[tagEnd - 1] === '/'
    const staticIdMatch = /\bid\s*=\s*(?:(["'])([^"']*)\1|\{\s*(["'])([^"']*)\3\s*\})/.exec(
      attrSlice
    )
    const staticId = staticIdMatch ? (staticIdMatch[2] ?? staticIdMatch[4] ?? '') : null
    const hasAnyIdAttr = /\bid\s*=/.test(attrSlice)
    const staticClassMatch = /\b(?:className|class)\s*=\s*(["'])([^"']*)\1/.exec(attrSlice)
    const staticClass = staticClassMatch ? staticClassMatch[2].trim().replace(/\s+/g, ' ') : null
    const hasAnyClassAttr = /\b(?:className|class)\s*=/.test(attrSlice)
    const boundStyle = /\s(?:v-bind:|:)style\s*=/.test(attrSlice)
    const hasStyleAttr = boundStyle || stylePositions.length > 0

    let innerText = null
    let textStart = -1
    let textEnd = -1
    if (!selfClosing) {
      const closeRe = new RegExp(`^([^<{]*)<\\/${escapeRe(tag)}\\s*>`, 'i')
      const cm = closeRe.exec(src.slice(tagEnd + 1))
      if (cm) {
        innerText = cm[1]
          .trim()
          .replace(
            /&(amp|lt|gt|#123|#125);/g,
            (_, key) => ({ amp: '&', lt: '<', gt: '>', '#123': '{', '#125': '}' })[key]
          )
        const leadWs = /^\s*/.exec(cm[1])?.[0]?.length || 0
        const trailWs = /\s*$/.exec(cm[1])?.[0]?.length || 0
        textStart = tagEnd + 1 + leadWs
        textEnd = tagEnd + 1 + cm[1].length - trailWs
      }
    }

    results.push({
      tagStart,
      insertPos,
      tagEnd,
      line: lineOfOffset(src, tagStart),
      col: colOfOffset(src, tagStart),
      staticId,
      hasAnyIdAttr,
      staticClass,
      hasAnyClassAttr,
      hasStyleAttr,
      stylePos: !boundStyle && stylePositions.length === 1 ? stylePositions[0] : -1,
      innerText,
      textStart,
      textEnd
    })
    tagRe.lastIndex = tagEnd + 1
  }
  return results
}

function findEnclosingOpeningTag(parsedTags, attrOffset) {
  for (const t of parsedTags) {
    if (attrOffset >= t.tagStart && attrOffset <= t.tagEnd) return t
  }
  return null
}

// Disambiguate among opening tags on an exact line using `exactCol` (when stamped directly on
// the element), `id`, static `className`, and direct `text` — refusing to guess when >1 remain!
function selectUniqueTagOnLine(tagsOnLine, exactCol, exactAnchor, element) {
  if (!tagsOnLine.length) return { tag: null, ambiguous: false }
  let pool = tagsOnLine

  if (exactCol > 0 && exactAnchor) {
    const exact = pool.filter((t) => t.col === exactCol)
    if (exact.length === 1) return { tag: exact[0], ambiguous: false }
    return { tag: null, ambiguous: true }
  }
  if (pool.length === 1) return { tag: pool[0], ambiguous: false }

  const wantedId = String(element?.id || '').trim()
  if (wantedId) {
    const exactId = pool.filter((t) => t.staticId === wantedId)
    if (exactId.length === 1) return { tag: exactId[0], ambiguous: false }
    if (exactId.length > 1) {
      pool = exactId
    } else {
      pool = pool.filter((t) => t.staticId === null && t.hasAnyIdAttr)
    }
  } else {
    const noStaticId = pool.filter((t) => !t.staticId)
    if (noStaticId.length > 0) pool = noStaticId
  }

  const wantedClass = String(element?.className || '')
    .trim()
    .replace(/\s+/g, ' ')
  if (!wantedClass) {
    pool = pool.filter((t) => !t.staticClass)
  } else if (pool.length > 1) {
    const exactCls = pool.filter((t) => t.staticClass === wantedClass)
    if (exactCls.length >= 1) pool = exactCls
  }

  const wantedText = String(element?.text || '').trim()
  if (wantedText && pool.length > 1) {
    const exactTxt = pool.filter((t) => t.innerText === wantedText)
    if (exactTxt.length >= 1) pool = exactTxt
  }

  if (pool.length === 1) return { tag: pool[0], ambiguous: false }
  if (pool.length > 1) return { tag: null, ambiguous: true }
  return { tag: null, ambiguous: false }
}

// Accept only a complete object of literal properties. A comma inside a call,
// spread or computed key is never a safe boundary for a string replacement.
function patchObject(body, tweaks) {
  const field =
    /\s*([A-Za-z_$][\w$]*)\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|-?(?:\d+(?:\.\d*)?|\.\d+))\s*(,|$)/y
  const keys = new Set()
  const edits = []
  while (body.slice(field.lastIndex).trim()) {
    const m = field.exec(body)
    if (!m || keys.has(m[1])) return null
    keys.add(m[1])
    const t = tweaks.find((t) => camelCssProp(t.prop) === m[1])
    if (t) edits.push([m.index + m[0].indexOf(m[2], m[0].indexOf(':')), m[2].length, t])
  }
  const value = (t) => JSON.stringify(rgbToHexIfPossible(t.after, t.prop))
  for (const [at, len, t] of edits.reverse())
    body = body.slice(0, at) + value(t) + body.slice(at + len)
  for (const t of tweaks) {
    const key = camelCssProp(t.prop)
    if (!/^[a-zA-Z_$][\w$]*$/.test(key)) return null
    if (keys.has(key)) continue
    keys.add(key)
    body = body.trimEnd()
    body += (body && !body.endsWith(',') ? ', ' : ' ') + key + ': ' + value(t) + ' '
  }
  return body
}

function declaration(prop) {
  return new RegExp(
    '(^|;)\\s*' + escapeRe(prop) + '\\s*:\\s*([^;]*?)(\\s*(?:!\\s*important\\s*)?)(?=;|$)',
    'gi'
  )
}
function patchDeclarations(body, tweaks) {
  // Do not treat a semicolon inside a string or comment as a declaration boundary.
  const quoted = body.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g) || []
  if (body.includes('/*') || quoted.some((s) => s.includes(';')) || /\{[^}]*;/.test(body))
    return null
  for (const t of tweaks) {
    const value = rgbToHexIfPossible(t.after, t.prop)
    const hits = [...body.matchAll(declaration(t.prop))]
    if (hits.length > 1) return null
    if (hits.length) {
      const m = hits[0]
      if (/[{}]|\b(?:v-bind|var)\s*\(/i.test(m[2])) return null
      const at = m.index + m[0].length - m[2].length - m[3].length
      body = body.slice(0, at) + value + body.slice(at + m[2].length)
    } else {
      const indent = body.includes('\n') ? '\n  ' : ' '
      body = body.trimEnd()
      body +=
        (body && !body.endsWith(';') ? ';' : '') +
        (body ? indent : '') +
        t.prop +
        ': ' +
        value +
        '; '
    }
  }
  return body
}

// Both the inspector and the writer use exactly the same CSS ranges.
function* styleBlocks(file) {
  const compact = (s) => s.replace(/\s+/g, '')
  const styles = /\.(vue|svelte)$/i.test(file.path)
    ? [...file.text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => [
        m[1],
        m.index + m[0].indexOf('>') + 1
      ])
    : [[file.text, 0]]
  for (const [css, offset] of styles) {
    const mask = css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (m) =>
      ' '.repeat(m.length)
    )
    const stack = []
    let start = 0
    for (const token of mask.matchAll(/[{};]/g)) {
      const i = token.index
      if (token[0] === '{') {
        const header = mask.slice(start, i)
        const sel = header.trim()
        if (stack.length) stack.at(-1).nested = true
        stack.push({
          sel,
          at: offset + start + header.length - header.trimStart().length,
          bodyStart: offset + i + 1
        })
      } else if (token[0] === '}' && stack.length) {
        const { sel, at, bodyStart, nested } = stack.pop()
        if (!nested && stack.every((p) => /^@media\b/i.test(p.sel))) {
          const media = stack.map((p) => compact(p.sel.slice(6))).join('|')
          yield { file, sel, at, bodyStart, media, body: file.text.slice(bodyStart, offset + i) }
        }
      }
      start = i + 1
    }
  }
}

async function locateStyles(rules) {
  const found = []
  const files = new Map()
  for (const hint of rules.slice(0, 24)) {
    const { path: raw, selector, media, prop } = hint || {}
    const path = normalizeSourceRelCandidate(raw)
    let location = null
    if (
      /\.(css|vue|svelte)$/i.test(path) &&
      typeof media === 'string' &&
      typeof prop === 'string' &&
      /^[a-z-]{0,64}$/.test(prop)
    ) {
      if (!files.has(path)) {
        const full = await safeRealTarget(path)
        const info = full && (await stat(full).catch(() => null))
        const text =
          info?.isFile() && info.size <= 2 * 1024 * 1024
            ? await readFile(full, 'utf8').catch(() => '')
            : ''
        files.set(path, [...styleBlocks({ path, text })])
      }
      const matches = files
        .get(path)
        .filter(
          (r) =>
            r.sel === selector &&
            r.media === (media || '').replace(/\s+/g, '') &&
            (!prop || declaration(prop).test(r.body))
        )
      if (matches.length === 1) {
        const r = matches[0]
        const decl = prop && declaration(prop).exec(r.body)
        // An empty property asks whether the selector exists in editable source.
        location = !decl
          ? { path, line: lineOfOffset(r.file.text, r.at) }
          : {
              path,
              line: lineOfOffset(r.file.text, r.bodyStart + decl.index + decl[0].indexOf(':')),
              value: decl[2].trim()
            }
      }
    }
    found.push(location)
  }
  return found
}

const scopeProps =
  /^(padding|margin|gap|border-radius|font-size|font-weight|color|background-color)$/
const editableSheet = (path) =>
  /\.css$/i.test(path) &&
  !/(?:^|\/)(?:node_modules|dist|\.git|\.vite)(?:\/|$)|\.module\.css$|[?#]/i.test(path)

// A token is writable only if both the browser and the original sheet identify
// the same single literal. Keep custom property names case sensitive.
function tokenLocation(file, name) {
  if (typeof name !== 'string' || !editableSheet(file.path) || !/^--[a-zA-Z_][\w-]*$/.test(name))
    return null
  const declaration = new RegExp('(?:^|[;{])\\s*' + escapeRe(name) + '\\s*:', 'g')
  const text = file.text
  const mask = text.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (m) =>
    ' '.repeat(m.length)
  )
  if ([...mask.matchAll(declaration)].length !== 1) return null
  for (const block of styleBlocks(file)) {
    if (block.media || !/^(?:html|:root|@theme|:root,\s*:host)$/.test(block.sel)) continue
    const hit = new RegExp(
      '(?:^|;)\\s*' + escapeRe(name) + '\\s*:\\s*([^;]+?)(?=\\s*(?:;|$))'
    ).exec(mask.slice(block.bodyStart, block.bodyStart + block.body.length))
    if (!hit) continue
    const start = block.bodyStart + hit.index + hit[0].length - hit[1].length
    const before = text.slice(start, start + hit[1].length)
    if (
      !/^(?:#[\da-f]{3,8}|-?[\d.]+(?:[a-z]+|%)?|(?:rgba?|hsla?|oklch)\([\d.,% /+-]+\)|transparent|black|white)$/i.test(
        before
      )
    )
      return null
    return { start, before }
  }
  return null
}

function localOverride(file, selector, tweaks) {
  if (
    typeof selector !== 'string' ||
    selector.length > 240 ||
    !/^(?:#[A-Za-z_][\w-]*|\[(?:data-id|data-key|data-testid|href)="[\w./-]+"\])(?: [a-z][a-z\d-]*(?:\.[A-Za-z_][\w-]*)?)?$/.test(
      selector
    )
  )
    return null
  const nl = file.text.includes('\r\n') ? '\r\n' : '\n'
  const vue = file.path.endsWith('.vue')
  const prefix = nl + (vue ? '<style>' + nl : '') + '/* uitune:instance */ ' + selector + ' {'
  const suffix = '}' + (vue ? nl + '</style>' : '') + nl
  const at = file.text.indexOf(prefix)
  let body = '',
    before = ''
  if (at !== -1) {
    if (at !== file.text.lastIndexOf(prefix)) return null
    const end = file.text.indexOf(suffix, at + prefix.length)
    if (end < 0) return null
    body = file.text.slice(at + prefix.length, end)
    if (/[{}\r\n]/.test(body)) return null
    before = prefix + body + suffix
  }
  const next = patchDeclarations(body, tweaks)
  if (next === null) return null
  const after = prefix + ' ' + next.trim() + ' ' + suffix
  file.text = before ? file.text.replace(before, () => after) : file.text + after
  return { before, after }
}

function scopedFailure(error) {
  return { ok: false, code: 'UNSAFE_SCOPE', error }
}

async function applyQuickPatch(element, tweaks, nextText, scope = 'auto', target) {
  if (!['auto', 'instance', 'component', 'global'].includes(scope))
    return scopedFailure('Unknown edit scope.')
  const direct = scope === 'instance' || scope === 'global'
  if (
    scope !== 'auto' &&
    (!element?.sourceExact || !element?.sourceLine || !element.sourceFile || !element.tag)
  )
    return scopedFailure('Select an element with an exact source anchor.')
  if (
    direct &&
    (nextText !== undefined ||
      !Array.isArray(tweaks) ||
      !tweaks.length ||
      tweaks.some(
        (t) =>
          !scopeProps.test(t?.prop) ||
          typeof t.after !== 'string' ||
          !/^[\w#.%(), +\/-]+$/.test(t.after) ||
          /\/\*|\*\/|url\s*\(|var\s*\(/i.test(t.after)
      ))
  )
    return scopedFailure('This scope accepts static styles only.')

  const { byPath, loadCss, preferredPath, authoritativeSource } =
    await loadSourcesForElement(element)
  const exactLine = Number(element?.sourceLine) || 0
  const exactCol = Number(element?.sourceCol) || 0
  const exactAnchor = element?.sourceExact !== false

  const source = byPath.get(preferredPath)
  const selectors = collectElementSelectors(element)
  const hints = Array.isArray(element?.cssRules)
    ? element.cssRules.map((h) => ({ ...h, path: normalizeSourceRelCandidate(h.path) }))
    : null
  let locked = null
  // Resolve identity before filtering on style/class presence. Never fall through to a sibling.
  if (exactAnchor && exactLine && element?.sourceFile && !authoritativeSource)
    return { ok: false, code: 'UNMATCHED_TARGET', error: 'Source file not found.' }
  if (source && element?.tag && exactLine) {
    const tags = parseOpeningTagsInRange(source.text, element.tag.toLowerCase())
    const pool = exactAnchor ? tags.filter((t) => t.line === exactLine) : tags
    locked = selectUniqueTagOnLine(pool, exactCol, exactAnchor, element).tag
    if (
      !locked ||
      (locked.staticId && element.id && locked.staticId !== element.id) ||
      (locked.innerText && element.text && locked.innerText !== element.text.trim())
    )
      return {
        ok: false,
        code: 'AMBIGUOUS_TARGET',
        error: 'Source location changed or ambiguous. Reselect the element.'
      }
  }
  if (
    locked &&
    source.path.endsWith('.svelte') &&
    tweaks?.some((t) =>
      new RegExp('\\sstyle:' + escapeRe(t.prop) + '(?=[=\\s/>|]|$)').test(
        source.text.slice(locked.insertPos, locked.tagEnd)
      )
    )
  )
    return { ok: false, error: 'This property is controlled by a Svelte directive.' }
  if (scope !== 'auto' && !locked) return scopedFailure('Cannot locate this template.')
  if (direct) {
    const path = normalizeSourceRelCandidate(target?.path)
    if (editableSheet(path)) await loadCss([{ path }])
    const file = byPath.get(path)
    if (
      !file ||
      (!editableSheet(path) && !(scope === 'instance' && file === source && path.endsWith('.vue')))
    )
      return scopedFailure('No editable stylesheet for this scope.')
    let diff
    if (scope === 'global') {
      const token = tokenLocation(file, target?.name)
      if (
        tweaks.length !== 1 ||
        !token ||
        token.before !== target.value ||
        target.confirmed !== true ||
        target.prop !== tweaks[0].prop
      )
        return scopedFailure('Select and confirm one unique, unchanged global variable.')
      const after = rgbToHexIfPossible(tweaks[0].after, tweaks[0].prop)
      file.text =
        file.text.slice(0, token.start) + after + file.text.slice(token.start + token.before.length)
      diff = { before: token.before, after }
    } else {
      if (target?.count !== 1 || !(diff = localOverride(file, target?.selector, tweaks)))
        return scopedFailure('A unique instance selector is required.')
    }
    const meta = { file }
    if (scope === 'instance')
      Object.assign(meta, {
        selector: target.selector,
        cssBeforeRule: diff.before,
        cssAfterRule: diff.after,
        cssRuleStartLine: lineOfOffset(file.text, file.text.indexOf(diff.after))
      })
    return commitChanges(
      new Map([[path, meta]]),
      diff,
      preferredPath,
      exactLine,
      exactCol,
      exactAnchor,
      element,
      scope
    )
  }
  const owns = (file, t) => !locked || (file === source && t.tagStart === locked.tagStart)
  if (scope === 'auto' && tweaks?.length && selectors.length && !locked?.hasStyleAttr)
    await loadCss(hints)
  const sources = [...byPath.values()]
  const pkgTw = await detectPkgTailwind()
  const usesTailwind =
    pkgTw.hasTw ||
    sources.some(
      (s) => s.path.endsWith('.css') && /@tailwind\b|@import\s+["']tailwindcss/i.test(s.text)
    )
  const isTailwindV4 =
    pkgTw.isV4 ||
    sources.some((s) => s.path.endsWith('.css') && /@import\s+["']tailwindcss["']/.test(s.text))
  const markTwImportant = (tok) => {
    const bare = tok.replace(/^!|!$/g, '')
    return isTailwindV4 ? `${bare}!` : `!${bare}`
  }

  // When an authoritative `sourceFile` was resolved, strictly confine template edits to that file
  // so an unpatchable dynamic element in CardA.tsx NEVER falls back to patching CardB.tsx!
  const templateFiles = authoritativeSource
    ? sources.filter(
        (s) => s.path === preferredPath && /\.(tsx|jsx|vue|html?|svelte|astro)$/i.test(s.path)
      )
    : [
        ...sources.filter(
          (s) => s.path === preferredPath && /\.(tsx|jsx|vue|html?|svelte|astro)$/i.test(s.path)
        ),
        ...sources.filter(
          (s) => s.path !== preferredPath && /\.(tsx|jsx|vue|html?|svelte|astro)$/i.test(s.path)
        )
      ]

  const fileJournalMeta = new Map()
  let diffPreview = null
  let ambiguousReason = ''

  // 1) Optional static text edit (recorded per-file so text + external CSS edits both persist!)
  if (typeof nextText === 'string' && element?.text && nextText !== element.text && element?.tag) {
    const safeTag = String(element.tag).toLowerCase()
    const wantedText = element.text.trim()
    const wantedId = String(element?.id || '').trim()
    const wantedClass = String(element?.className || '')
      .trim()
      .replace(/\s+/g, ' ')
    const matches = []

    for (const file of templateFiles) {
      const tags = parseOpeningTagsInRange(file.text, safeTag)
      for (const t of tags) {
        if (!owns(file, t) || t.innerText !== wantedText || t.textStart < 0) continue
        if (wantedId && t.staticId && t.staticId !== wantedId) continue
        let score = 20
        if (file.path === preferredPath) score += 30
        if (exactLine > 0) {
          const dist = Math.abs(t.line - exactLine)
          if (dist === 0) score += 80
          else if (dist <= 2) score += 45
          else if (dist <= 8) score += 15
        }
        if (
          exactCol > 0 &&
          exactAnchor &&
          t.line === exactLine &&
          Math.abs(t.col - exactCol) <= 2
        ) {
          score += 120
        }
        if (wantedId) {
          if (t.staticId === wantedId) score += 90
          else if (!t.hasAnyIdAttr) score -= 60
        }
        if (wantedClass && t.staticClass) {
          if (t.staticClass === wantedClass) score += 40
          else if (
            wantedClass.split(' ').some((c) => c.length > 2 && t.staticClass.split(' ').includes(c))
          ) {
            score += 20
          }
        }
        matches.push({ file, start: t.textStart, end: t.textEnd, score })
      }
    }

    matches.sort((a, b) => b.score - a.score)
    if (!matches.length || (matches.length > 1 && matches[0].score === matches[1].score)) {
      return {
        ok: false,
        code: matches.length > 1 ? 'AMBIGUOUS_TARGET' : 'UNMATCHED_TEXT',
        error: 'Dynamic or repeated text node — cannot uniquely patch text literal.'
      }
    }
    const best = matches[0]
    const safe = nextText
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('{', '&#123;')
      .replaceAll('}', '&#125;')
    best.file.text = best.file.text.slice(0, best.start) + safe + best.file.text.slice(best.end)
    diffPreview = { before: wantedText, after: safe }
    fileJournalMeta.set(best.file.path, { file: best.file, selector: '' })
  }

  // 2) Style tweaks
  if (Array.isArray(tweaks) && tweaks.length > 0) {
    if (
      tweaks.some(
        (t) =>
          !/^[-a-z]+$/.test(t.prop) || typeof t.after !== 'string' || /[;{}<>"'\r\n]/.test(t.after)
      )
    )
      return { ok: false, error: 'Unsupported style literal.' }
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

    const tryPatchCssRule = () => {
      if (locked?.hasStyleAttr) return
      const hits = []
      const compact = (s) => s.replace(/\s+/g, '')
      for (const file of styleHolders) {
        for (const { sel, at, bodyStart, media, body } of styleBlocks(file)) {
          // A matched global/reset rule must not become the selected element's owner.
          const targeted =
            selectors.some(
              (s) => sel === s || (sel.endsWith(s) && /[\s>+~]/.test(sel.at(-s.length - 1)))
            ) && !sel.includes(',')
          if (targeted) {
            const matches = hints
              ? hints.some(
                  (h) =>
                    (!h.path || h.path === file.path) &&
                    h.selector === sel &&
                    compact(h.media || '') === media
                )
              : selectors.includes(sel)
            if (matches) {
              const score = tweaks.reduce((sum, t) => {
                const m = declaration(t.prop).exec(body)
                if (!m) return sum
                const active = hints?.some(
                  (h) =>
                    (!h.path || h.path === file.path) &&
                    h.selector === sel &&
                    compact(h.media || '') === media &&
                    h.wins?.includes(t.prop)
                )
                return (
                  sum +
                  (active ? 100 : 0) +
                  (m[2].trim() === t.before ? 2 : 1) +
                  (m[3].includes('!') ? 4 : 0)
                )
              }, 0)
              hits.push({ file, sel, at, bodyStart, body, score, media })
            }
          }
        }
      }
      if (!hits.length) return
      hits.sort((a, b) => b.score - a.score)
      const { file, sel, at, bodyStart, body, score, media } = hits[0]
      const next = patchDeclarations(body, tweaks)
      if (
        hits[1]?.score === score ||
        (!hints &&
          (media || hits.some((h) => h.media)) &&
          !tweaks.some((t) => declaration(t.prop).exec(body)?.[2].trim() === t.before)) ||
        next === null
      ) {
        ambiguousReason = 'Multiple or unsupported CSS declarations. Select a unique static rule.'
        return
      }
      const end = bodyStart + body.length + 1
      const before = file.text.slice(at, end)
      const after = file.text.slice(at, bodyStart) + next + '}'
      file.text = file.text.slice(0, at) + after + file.text.slice(end)
      // A combined text + style patch in a single SFC needs one complete undo slice.
      if (!fileJournalMeta.has(file.path))
        fileJournalMeta.set(file.path, {
          file,
          selector: sel,
          cssBeforeRule: before,
          cssAfterRule: after,
          cssRuleStartLine: lineOfOffset(file.orig, at)
        })
      patchedStyles = true
      diffPreview = { before, after }
    }

    if (scope === 'auto' && selectors.length && !(hasTailwindUtility && usesTailwind)) {
      tryPatchCssRule()
    }

    // 2a) Tailwind CSS (existing className/class/cn()/template-literal, OR adding className to a uniquely identified tag!)
    if (
      scope === 'auto' &&
      !patchedStyles &&
      !ambiguousReason &&
      !locked?.hasStyleAttr &&
      usesTailwind &&
      element?.tag
    ) {
      const safeTag = String(element.tag).toLowerCase()
      const wanted = rawClass ? rawClass.split(' ') : []
      const runtimeSet = new Set(wanted)
      const wantedId = String(element?.id || '').trim()
      const wantedText = String(element?.text || '').trim()
      const attrRe = /\b(className|class)\s*=\s*(["'])([^"']*)\2/g
      const tplRe = /\b(className|class)\s*=\s*\{\s*`([^`$\\]+)(?=\$\{|`)/g
      const helperRe =
        /\bclassName\s*=\s*\{\s*(cn|clsx|twMerge|cx)\s*\(\s*(["'])([^"'\\]+)\2(?=\s*[,)])/g
      const candidates = []

      if (rawClass) {
        for (const file of templateFiles) {
          const parsedTags = parseOpeningTagsInRange(file.text, safeTag)
          const scoreAttrMatch = (from, base) => {
            const enc = findEnclosingOpeningTag(parsedTags, from)
            if (!enc || !owns(file, enc)) return -1
            if (wantedId && enc.staticId && enc.staticId !== wantedId) return -1
            let s = base
            if (file.path === preferredPath) s += 25
            if (exactLine > 0) {
              const dist = Math.abs(enc.line - exactLine)
              if (dist === 0) s += 80
              else if (dist <= 3) s += 40
              else if (dist <= 8) s += 12
            }
            if (
              exactCol > 0 &&
              exactAnchor &&
              enc.line === exactLine &&
              Math.abs(enc.col - exactCol) <= 2
            ) {
              s += 130
            }
            if (wantedId) {
              if (enc.staticId === wantedId) s += 95
              else if (!enc.hasAnyIdAttr) s -= 65
            }
            if (wantedText && enc.innerText !== null) {
              if (enc.innerText === wantedText) s += 35
              else s -= 20
            }
            return s
          }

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
            const score = scoreAttrMatch(m.index, base)
            if (score < 0) continue
            const valStart = m.index + m[0].indexOf(m[2]) + 1
            candidates.push({ file, valStart, valEnd: valStart + val.length, val, score })
          }
          for (const m of file.text.matchAll(tplRe)) {
            const val = m[2]
            const norm = val.trim().replace(/\s+/g, ' ')
            const toks = norm ? norm.split(' ').filter(Boolean) : []
            const base = toks.length && toks.every((t) => runtimeSet.has(t)) ? 72 : 0
            if (!base) continue
            const score = scoreAttrMatch(m.index, base)
            if (score < 0) continue
            const tickIdx = m[0].indexOf('`')
            const valStart = m.index + tickIdx + 1
            const trailingSpace = /\s+$/.exec(val)?.[0] || ''
            candidates.push({
              file,
              valStart,
              valEnd: valStart + val.length - trailingSpace.length,
              val: val.slice(0, val.length - trailingSpace.length),
              score
            })
          }
          for (const m of file.text.matchAll(helperRe)) {
            const val = m[3]
            const norm = val.trim().replace(/\s+/g, ' ')
            const toks = norm.split(' ').filter(Boolean)
            const base =
              norm === rawClass ? 100 : toks.length && toks.every((t) => runtimeSet.has(t)) ? 80 : 0
            if (!base) continue
            const score = scoreAttrMatch(m.index, base)
            if (score < 0) continue
            const valStart = m.index + m[0].indexOf(m[2]) + 1
            candidates.push({ file, valStart, valEnd: valStart + val.length, val, score })
          }
        }
      } else if (preferredPath && exactLine > 0) {
        const file = templateFiles.find((f) => f.path === preferredPath)
        if (file) {
          const allTags = parseOpeningTagsInRange(file.text, safeTag)
          const onLine = allTags.filter((t) => owns(file, t) && !t.hasAnyClassAttr)
          const picked = selectUniqueTagOnLine(onLine, exactCol, exactAnchor, element)
          if (picked.ambiguous) {
            ambiguousReason =
              'Multiple elements on the same line match — refused to auto-patch ambiguous target.'
          } else if (picked.tag) {
            const attrName = /\.(tsx|jsx)$/i.test(file.path) ? 'className' : 'class'
            const tokens = []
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
              file.text =
                file.text.slice(0, picked.tag.insertPos) +
                added +
                file.text.slice(picked.tag.insertPos)
              fileJournalMeta.set(file.path, { file, selector: '' })
              patchedStyles = true
              diffPreview = { before: `<${element.tag}>`, after: `<${element.tag}${added}>` }
            }
          }
        }
      }

      candidates.sort((a, b) => b.score - a.score)
      if (!patchedStyles && candidates.length > 1 && candidates[0].score === candidates[1].score) {
        ambiguousReason =
          'Multiple identical Tailwind candidates match with equal confidence — refused to guess.'
      } else if (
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
          fileJournalMeta.set(best.file.path, { file: best.file, selector: '' })
          patchedStyles = true
          diffPreview = { before: best.val, after: nextClass }
        }
      }
    }

    // 2b) Vue <style scoped> or unique CSS rule in .css / .vue files
    if (
      scope === 'auto' &&
      !patchedStyles &&
      !ambiguousReason &&
      hasTailwindUtility &&
      usesTailwind
    ) {
      tryPatchCssRule()
    }

    // Inline fallback is confined to the same opening tag as text and utility edits.
    if (!patchedStyles && !ambiguousReason && locked) {
      const { insertPos, tagEnd, stylePos } = locked
      const attrs = source.text.slice(insertPos, tagEnd)
      const jsx = /\.[cm]?[jt]sx$/i.test(source.path)
      const match =
        stylePos < 0
          ? null
          : (jsx ? /^style\s*=\s*\{\s*\{([\s\S]*?)\}\s*\}/ : /^style\s*=\s*(["'])(.*?)\1/s).exec(
              source.text.slice(stylePos, tagEnd)
            )
      if ((!locked.hasStyleAttr || match) && !/\{\s*\.\.\./.test(attrs)) {
        const before = match?.[0] || ''
        const start = match ? stylePos : insertPos
        const body = jsx
          ? patchObject(match?.[1] || '', tweaks)
          : patchDeclarations(match?.[2] || '', tweaks)
        if (body !== null) {
          const quote = match?.[1] || '"'
          const after =
            (match ? '' : ' ') +
            (jsx ? 'style={{' + body + '}}' : 'style=' + quote + body.trimEnd() + quote)
          source.text =
            source.text.slice(0, start) + after + source.text.slice(start + before.length)
          fileJournalMeta.set(source.path, { file: source, selector: '' })
          patchedStyles = true
          diffPreview = { before, after }
        }
      }
    }

    if (!patchedStyles) {
      return {
        ok: false,
        code: ambiguousReason ? 'AMBIGUOUS_TARGET' : 'UNMATCHED_STYLE',
        error:
          ambiguousReason ||
          'Dynamic or shared styling — could not resolve a unique static style target.'
      }
    }
  }

  return commitChanges(
    fileJournalMeta,
    diffPreview,
    preferredPath,
    exactLine,
    exactCol,
    exactAnchor,
    element,
    scope
  )
}

async function commitChanges(
  fileJournalMeta,
  diffPreview,
  preferredPath,
  exactLine,
  exactCol,
  exactAnchor,
  element,
  scope
) {
  const touchedList = [...fileJournalMeta.values()].map((m) => m.file)
  if (!touchedList.length) {
    return { ok: false, error: 'No matching source change produced' }
  }
  const changedFiles = touchedList.filter((f) => f.text !== f.orig)
  if (!changedFiles.length) {
    return {
      ok: true,
      path: touchedList[0].path,
      paths: touchedList.map((f) => f.path),
      opIds: [],
      alreadySynced: true,
      diff: diffPreview
    }
  }

  // Atomic multi-file commit with rollback if any write fails
  const committed = []
  try {
    for (const f of changedFiles) {
      if ((await readFile(f.full, 'utf8')) !== f.orig)
        throw new Error('Source changed during edit.')
      await writeFileAtomic(f.full, f.text)
      committed.push(f)
    }
  } catch (err) {
    for (let i = committed.length - 1; i >= 0; i--) {
      await writeFileAtomic(committed[i].full, committed[i].orig).catch(() => {})
    }
    throw err
  }

  const opIds = []
  for (const f of changedFiles) {
    const meta = fileJournalMeta.get(f.path) || {}
    const slice =
      meta.selector && meta.cssBeforeRule !== undefined && meta.cssAfterRule
        ? {
            startLine: meta.cssRuleStartLine,
            origSlice: meta.cssBeforeRule,
            curSlice: meta.cssAfterRule
          }
        : computeDiffSlice(f.orig, f.text)
    const id = ++journalSeq
    opIds.push(id)
    patchJournal.push({
      scope,
      id,
      path: f.path,
      full: f.full,
      selector: meta.selector || '',
      sourceFile: preferredPath || f.path,
      sourceLine: exactLine,
      sourceCol: exactAnchor ? exactCol : 0,
      tag: String(element?.tag || '').toLowerCase(),
      idAttr: element?.id || '',
      startLine: slice.startLine,
      origSlice: slice.origSlice,
      curSlice: slice.curSlice
    })
  }

  const paths = changedFiles.map((f) => f.path)
  return { ok: true, path: paths[0], paths, opIds, diff: diffPreview }
}

async function resetElementPatches(element, explicitOpIds) {
  const opIdSet =
    Array.isArray(explicitOpIds) && explicitOpIds.length > 0
      ? new Set(explicitOpIds.map((n) => Number(n)).filter(Boolean))
      : null

  let preferredPath = ''
  if (!opIdSet) {
    const uiList = await scanFiles(root, [], uiSourceExt, 2500)
    preferredPath = await resolvePreferredPath(uiList, element)
  }
  const exactLine = Number(element?.sourceLine) || 0
  const exactCol = element?.sourceExact !== false ? Number(element?.sourceCol) || 0 : 0
  const selectors = collectElementSelectors(element)
  const tag = String(element?.tag || '').toLowerCase()
  const idAttr = String(element?.id || '').trim()
  const lastSyncedSet = new Set(
    String(element?.lastSyncedPath || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  )

  const isComponentScopedPath = (p) => /\.(vue|svelte|astro|[cm]?[jt]sx|html?)$/i.test(p)

  const matchesEntry = (entry) => {
    if (opIdSet) return opIdSet.has(entry.id)
    if (entry.scope !== 'auto') return false

    const targetComponent = preferredPath || ([...lastSyncedSet].find(isComponentScopedPath) ?? '')

    // Strict component-scope isolation: edits inside `.vue` (`<style scoped>`), `.tsx`, `.svelte`, etc.
    // MUST match the target component file path — resetting CompA.vue NEVER touches CompB.vue!
    if (isComponentScopedPath(entry.path)) {
      if (!targetComponent || entry.path !== targetComponent) return false
    } else if (preferredPath && entry.sourceFile && entry.sourceFile !== preferredPath) {
      return false
    }

    if (entry.selector) {
      if (!selectors.includes(entry.selector)) return false
      if (
        isComponentScopedPath(entry.path) ||
        (preferredPath && entry.sourceFile === preferredPath)
      ) {
        if (exactLine > 0 && entry.sourceLine > 0 && entry.sourceLine !== exactLine) return false
        if (exactCol > 0 && entry.sourceCol > 0 && entry.sourceCol !== exactCol) return false
      }
      return Boolean(preferredPath || lastSyncedSet.has(entry.path) || !entry.sourceFile)
    }

    if (targetComponent && entry.path === targetComponent) {
      if (exactLine > 0 && entry.sourceLine > 0) {
        if (entry.sourceLine !== exactLine) return false
        if (exactCol > 0 && entry.sourceCol > 0 && entry.sourceCol !== exactCol) return false
        if (idAttr && entry.idAttr && entry.idAttr !== idAttr) return false
        return true
      }
      if (idAttr && entry.idAttr) return entry.idAttr === idAttr
      if (lastSyncedSet.has(entry.path) && (!entry.tag || entry.tag === tag)) return true
    }

    return false
  }

  const matchedIds = new Set()
  const toUndo = []
  for (let i = patchJournal.length - 1; i >= 0; i--) {
    if (matchesEntry(patchJournal[i])) toUndo.push(patchJournal[i])
  }
  if (!toUndo.length) {
    return { ok: true, reset: false, undoneCount: 0, paths: [], conflicts: [] }
  }

  const fileTexts = new Map()
  const modifiedFiles = new Map()
  const touchedPaths = new Set()
  const conflicts = []
  let undoneCount = 0

  for (const entry of toUndo) {
    if (!fileTexts.has(entry.full)) {
      const disk = await readFile(entry.full, 'utf8').catch(() => null)
      if (disk === null) {
        conflicts.push(entry.path)
        continue
      }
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
    } else {
      conflicts.push(entry.path)
    }
  }

  if (conflicts.length) return { ok: false, reset: false, conflicts, undoneCount: 0, paths: [] }
  for (const [full, nextText] of modifiedFiles.entries()) {
    await writeFileAtomic(full, nextText)
  }

  for (let i = patchJournal.length - 1; i >= 0; i--) {
    if (matchedIds.has(patchJournal[i].id)) patchJournal.splice(i, 1)
  }

  return {
    ok: true,
    reset: undoneCount > 0,
    undoneCount,
    paths: [...touchedPaths],
    conflicts
  }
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
      clientId: typeof msg.clientId === 'string' ? msg.clientId : '',
      deviceId: dev?.id || '',
      deviceKind: msg.deviceKind || dev?.kind || 'web',
      route: typeof msg.route === 'string' ? msg.route : '/',
      viewport: msg.viewport && typeof msg.viewport === 'object' ? msg.viewport : null,
      syncState: typeof msg.syncState === 'string' ? msg.syncState : 'idle',
      element: msg.element || null,
      tweaks: Array.isArray(msg.tweaks) ? msg.tweaks : [],
      syncedTweaks: Array.isArray(msg.syncedTweaks) ? msg.syncedTweaks : [],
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
      const authed = isAuthed(req, url)
      return send(200, {
        ok: true,
        project: basename(root),
        port: actualPort,
        ...(authed ? { root, lanIp, exposeLan } : {}),
        targetUrl: targetOrigin,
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
          clientId: typeof body.clientId === 'string' ? body.clientId : '',
          deviceKind: body.deviceKind || 'web',
          route: typeof body.route === 'string' ? body.route : '/',
          viewport: body.viewport && typeof body.viewport === 'object' ? body.viewport : null,
          syncState: typeof body.syncState === 'string' ? body.syncState : 'idle',
          element: body.element || null,
          tweaks: Array.isArray(body.tweaks) ? body.tweaks : [],
          syncedTweaks: Array.isArray(body.syncedTweaks) ? body.syncedTweaks : [],
          nextText: body.nextText,
          note: typeof body.note === 'string' ? body.note : ''
        }
        broadcastWs({ type: 'selection', selection: latestSelection })
        return send(200, { ok: true })
      }
    }

    if (req.method === 'POST' && routePath === '/style-sources') {
      if (!isAuthed(req, url)) return send(401, { error: 'Missing or invalid token' })
      const { rules } = await readJson(req)
      return send(200, await locateStyles(Array.isArray(rules) ? rules : []))
    }

    if (req.method === 'POST' && routePath === '/quick-patch') {
      if (!isAuthed(req, url)) return send(401, { error: 'Missing or invalid token' })
      const { element, tweaks, nextText, clientId, scope, target } = await readJson(req)
      const result = await withWriteLock(() =>
        applyQuickPatch(element, tweaks, nextText, scope, target)
      )
      if (result.ok) {
        // Only the requesting browser can verify that HMR actually updated the page.
        broadcastWs({
          type: 'applied',
          clientId: clientId || '',
          path: result.path,
          paths: result.paths || [result.path],
          opIds: result.opIds || [],
          diff: result.diff
        })
      }
      return send(result.ok ? 200 : 422, result)
    }

    if (req.method === 'POST' && routePath === '/reset') {
      if (!isAuthed(req, url)) return send(401, { error: 'Missing or invalid token' })
      const { element, opIds, clientId } = await readJson(req)
      const result = await withWriteLock(() => resetElementPatches(element, opIds))
      if (result.reset) {
        broadcastWs({
          type: 'reset',
          clientId: clientId || '',
          paths: result.paths
        })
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
      const writeRes = await withWriteLock(async () => {
        const conflicts = []
        const verified = []
        for (const item of files) {
          const full = await safeRealTarget(item?.path)
          if (!full || typeof item.next !== 'string') {
            return { status: 400, body: { error: 'Invalid file entry: ' + String(item?.path) } }
          }
          if (item.created) {
            try {
              await stat(full)
              conflicts.push(item.path)
              continue
            } catch (err) {
              if (err?.code !== 'ENOENT') {
                return { status: 500, body: { error: `Failed to inspect ${item.path}` } }
              }
            }
            verified.push({ path: item.path, full, next: item.next, created: true, prevText: '' })
          } else {
            if (typeof item.expected !== 'string') {
              return {
                status: 400,
                body: { error: 'Missing expected baseline: ' + String(item.path) }
              }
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
          return { status: 409, body: { error: 'Conflict on disk', conflicts } }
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
            await writeFileAtomic(item.full, item.next)
          }
        }
        return { status: 200, body: { ok: true, written: verified.map((v) => v.path) } }
      })
      return send(writeRes.status, writeRes.body)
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
    exposeLan && lanIp && targetOrigin
      ? `http://${lanIp}:${actualPort}/?__ut=${encodeURIComponent(token)}`
      : ''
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
