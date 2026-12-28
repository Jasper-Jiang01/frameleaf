// Zero-dependency static preview server for `dist/` (compatible with Playwright webServer)
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dist = resolve(__dirname, '..', 'dist')

const args = process.argv.slice(2)
function readFlag(name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const host = readFlag('--host', '127.0.0.1')
const port = Number(readFlag('--port', '5387'))

const mimes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif'
}

createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', `http://${host}:${port}`)
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html'
    const full = resolve(dist, rel)
    if (full !== dist && !full.startsWith(dist + sep)) {
      res.writeHead(403)
      res.end('Forbidden')
      return
    }
    const data = await readFile(full)
    res.writeHead(200, { 'Content-Type': mimes[extname(full).toLowerCase()] || 'text/plain' })
    res.end(data)
  } catch {
    const fallback = await readFile(resolve(dist, 'index.html')).catch(() => null)
    if (fallback) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(fallback)
    } else {
      res.writeHead(404)
      res.end('Not found')
    }
  }
}).listen(port, host, () => {
  console.log(`uitune preview server listening on http://${host}:${port}`)
})
