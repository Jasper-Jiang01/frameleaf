// Frameleaf Local Dev Bridge (PoC)
// Exposes a strictly loopback-only HTTP bridge for real local frontend projects
// so Frameleaf can inspect files and apply verified minimal patches without
// overwriting concurrent edits made by Codex or teammates.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, relative, resolve, sep } from 'node:path'

const args = process.argv.slice(2)
const dirArg = args.find((a) => !a.startsWith('--'))
if (!dirArg) {
  console.error('用法：npm run bridge -- <本地项目目录> [--port 5390] [--url http://localhost:5174]')
  process.exit(1)
}
const portFlag = args.indexOf('--port')
const urlFlag = args.indexOf('--url')
const port = portFlag >= 0 ? Number(args[portFlag + 1]) : Number(process.env.PORT || 5390)
const targetUrl = urlFlag >= 0 ? args[urlFlag + 1] : ''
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
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 2 * 1024 * 1024) rejectBody(Error('Body too large'))
    })
    req.on('end', () => {
      try {
        resolveBody(raw ? JSON.parse(raw) : {})
      } catch {
        rejectBody(Error('Invalid JSON'))
      }
    })
    req.on('error', rejectBody)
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
    if (req.method === 'GET' && url.pathname === '/health') {
      const files = await scanFiles(root)
      return send(200, {
        ok: true,
        project: basename(root),
        root,
        targetUrl,
        filesCount: files.length
      })
    }
    if (req.method === 'GET' && url.pathname === '/files') {
      const files = await scanFiles(root)
      return send(200, { files })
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
    return send(404, { error: 'Not found' })
  } catch (err) {
    return send(500, { error: err instanceof Error ? err.message : String(err) })
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(
    JSON.stringify({
      ready: true,
      url: `http://127.0.0.1:${port}`,
      project: basename(root),
      token
    })
  )
})
