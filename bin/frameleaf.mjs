#!/usr/bin/env node
// Frameleaf CLI — launch local bridge + Frameleaf Studio UI in one command.
// Usage:
//   npx frameleaf [project-dir] [--url http://localhost:5174] [--port 5390] [--ui-port 5389] [--no-detect] [--no-open]

import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(__dirname, '..')
const distDir = resolve(pkgRoot, 'dist')
const bridgeScript = resolve(pkgRoot, 'scripts', 'bridge.mjs')

const args = process.argv.slice(2)
if (args.includes('-h') || args.includes('--help')) {
  console.log(`Frameleaf — Visual workbench for existing web projects

Usage:
  frameleaf [project-dir] [options]

Options:
  --url <dev-server-url>  Proxy a running local dev server (e.g. http://localhost:5174)
  --port <number>         Local bridge port (default: 5390)
  --ui-port <number>      Local Studio UI port when serving dist/ (default: 5389)
  --no-detect             Do not auto-probe common local dev server ports
  --no-open               Do not automatically open the browser
  -v, --version           Print version
  -h, --help              Show this help`)
  process.exit(0)
}

if (args.includes('-v') || args.includes('--version')) {
  const pkg = JSON.parse(await readFile(resolve(pkgRoot, 'package.json'), 'utf8'))
  console.log(pkg.version)
  process.exit(0)
}

function readFlag(name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const flagValues = new Set(['--url', '--port', '--ui-port'])
let dirArg = '.'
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

const projectDir = resolve(dirArg)
const bridgePort = Number(readFlag('--port', process.env.PORT || '5390'))
const uiPort = Number(readFlag('--ui-port', '5389'))
let targetUrl = readFlag('--url', '')
const noDetect = args.includes('--no-detect')
const noOpen = args.includes('--no-open')
const token = process.env.FRAMELEAF_BRIDGE_TOKEN || randomBytes(16).toString('hex')

async function detectDevServer(excludePorts) {
  const candidates = [5173, 5174, 3000, 4173, 3001, 8080, 8000].filter(
    (p) => !excludePorts.has(p)
  )
  const checks = await Promise.all(
    candidates.map(async (p) => {
      const origin = `http://localhost:${p}`
      try {
        const res = await fetch(origin + '/', {
          signal: AbortSignal.timeout(350),
          redirect: 'manual'
        })
        const ct = res.headers.get('content-type') || ''
        if (res.status < 500 && ct.includes('text/html')) return origin
      } catch {
        // Ignore unreachable port
      }
      return ''
    })
  )
  return checks.find(Boolean) || ''
}

if (!targetUrl && !noDetect) {
  const detected = await detectDevServer(new Set([bridgePort, uiPort]))
  if (detected) {
    targetUrl = detected
    console.log(`Auto-detected local dev server: ${detected}`)
  } else {
    console.log(
      'No running local dev server detected; starting folder bridge only. Pass --url http://localhost:<port> if needed.'
    )
  }
}

const bridgeArgs = [bridgeScript, projectDir, '--port', String(bridgePort)]
if (targetUrl) bridgeArgs.push('--url', targetUrl)

const bridgeProc = spawn(process.execPath, bridgeArgs, {
  stdio: 'inherit',
  env: { ...process.env, FRAMELEAF_BRIDGE_TOKEN: token }
})

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
}

let uiServer = null
const bridgeUrl = `http://127.0.0.1:${bridgePort}`

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try {
    const child = spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true })
    child.unref()
  } catch {
    // Ignore if no desktop browser launcher is available
  }
}

if (existsSync(resolve(distDir, 'index.html'))) {
  uiServer = createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${uiPort}`)
      const cleanPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '')
      let filePath = resolve(distDir, cleanPath || 'index.html')
      if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      try {
        const info = await stat(filePath)
        if (info.isDirectory()) filePath = resolve(filePath, 'index.html')
      } catch {
        filePath = resolve(distDir, 'index.html')
      }
      const data = await readFile(filePath)
      const mime = mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream'
      res.writeHead(200, { 'Content-Type': mime })
      res.end(data)
    } catch {
      res.writeHead(500)
      res.end('Internal Server Error')
    }
  })

  uiServer.listen(uiPort, '127.0.0.1', () => {
    const launchUrl = `http://127.0.0.1:${uiPort}/?bridge=${encodeURIComponent(bridgeUrl)}&token=${encodeURIComponent(token)}`
    console.log(`\nFrameleaf Studio UI: http://127.0.0.1:${uiPort}`)
    console.log(`Auto-connect URL:    ${launchUrl}\n`)
    if (!noOpen) openBrowser(launchUrl)
  })
} else {
  console.log(
    `\nNote: dist/ not found. Run \`npm run build\` first or open your running Frameleaf dev server and connect to ${bridgeUrl}\n`
  )
}

function shutdown() {
  uiServer?.close()
  bridgeProc.kill('SIGTERM')
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
bridgeProc.on('exit', (code) => {
  uiServer?.close()
  process.exit(code ?? 0)
})
