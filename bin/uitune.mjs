#!/usr/bin/env node
// uitune CLI — Universal live UI inspector & minimal-diff tweaker across
// Web (localhost), Desktop Clients (Electron / Tauri), and Mobile (LAN QR + 60fps Remote Sync).

import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderQrTerminal } from '../scripts/qr.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(__dirname, '..')
const bridgeScript = resolve(pkgRoot, 'scripts', 'bridge.mjs')
const mcpScript = resolve(pkgRoot, 'scripts', 'mcp.mjs')

const args = process.argv.slice(2)

if (args.includes('--mcp') || args[0] === 'mcp') {
  const mcpArgs = args.filter((a, i) => !(i === 0 && a === 'mcp'))
  const child = spawn(process.execPath, [mcpScript, ...mcpArgs], { stdio: 'inherit' })
  child.on('exit', (code) => process.exit(code ?? 0))
  await new Promise(() => {})
}

if (args.includes('-h') || args.includes('--help')) {
  console.log(`uitune — Point, scrub & live-tune UI across Web, Desktop Clients & Mobile with minimal diffs

Usage:
  npx uitune [project-dir] [options]

Options:
  --url <dev-server-url>  Connect to a running local dev server (auto-detected by default)
  --host                  Expose LAN URL + terminal QR code for real iPhone / Android live tuning
  --remote                Also open the Multi-Device Remote Control Panel on desktop
  --mcp                   Run as an MCP server (stdio) for Claude Code, Cursor, or Antigravity
  --port <number>         Local uitune bridge port (default: 5390)
  --no-detect             Skip auto-probing common local dev server ports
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

const flagValues = new Set(['--url', '--port'])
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
let targetUrl = readFlag('--url', '')
const exposeLan = args.includes('--host')
const openRemote = args.includes('--remote')
const noDetect = args.includes('--no-detect')
const noOpen = args.includes('--no-open')
const token = process.env.UITUNE_BRIDGE_TOKEN || randomBytes(12).toString('hex')

// Common frontend & desktop-client dev ports (5173 Vite/Electron, 3000 Next/Nuxt, 1420 Tauri, 4321 Astro, 8080 Vue CLI)
async function detectDevServer(excludePorts) {
  const candidates = [5173, 3000, 1420, 5174, 4173, 3001, 4321, 8080, 8000].filter(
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
      } catch {}
      return ''
    })
  )
  return checks.find(Boolean) || ''
}

let staticServer = null
const staticMimes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
}

if (!targetUrl) {
  const detected = noDetect ? '' : await detectDevServer(new Set([bridgePort]))
  if (detected) {
    targetUrl = detected
  } else if (existsSync(resolve(projectDir, 'index.html'))) {
    // Zero-config static HTML/CSS fallback server so plain folders work immediately!
    staticServer = createServer(async (req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1')
        const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html'
        let full = resolve(projectDir, rel)
        if (full !== projectDir && !full.startsWith(projectDir + sep)) {
          res.writeHead(403)
          res.end('Forbidden')
          return
        }
        const info = await stat(full).catch(() => null)
        if (info?.isDirectory()) full = resolve(full, 'index.html')
        const bytes = await readFile(full)
        res.writeHead(200, {
          'Content-Type': staticMimes[extname(full).toLowerCase()] || 'application/octet-stream'
        })
        res.end(bytes)
      } catch {
        res.writeHead(404)
        res.end('Not found')
      }
    })
    await new Promise((ok) => staticServer.listen(0, '127.0.0.1', ok))
    const sPort = staticServer.address().port
    targetUrl = `http://127.0.0.1:${sPort}`
  }
}

const bridgeArgs = [bridgeScript, projectDir, '--port', String(bridgePort)]
if (targetUrl) bridgeArgs.push('--url', targetUrl)
if (exposeLan) bridgeArgs.push('--host')

const bridgeProc = spawn(process.execPath, bridgeArgs, {
  stdio: ['ignore', 'pipe', 'inherit'],
  env: { ...process.env, UITUNE_BRIDGE_TOKEN: token }
})

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try {
    const child = spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true })
    child.unref()
  } catch {}
}

let announced = false
bridgeProc.stdout.on('data', (chunk) => {
  const text = String(chunk).trim()
  if (!announced && text.includes('"ready":true')) {
    announced = true
    try {
      const info = JSON.parse(text.split('\n')[0])
      console.log(
        `\n\x1b[32m●\x1b[0m \x1b[1muitune\x1b[0m ready for \x1b[1m${info.project}\x1b[0m\n`
      )
      if (targetUrl) {
        console.log(`  \x1b[36m➜\x1b[0m  \x1b[1mLive Embedded App:\x1b[0m     ${info.url}`)
      }
      console.log(`  \x1b[35m➜\x1b[0m  \x1b[1mRemote Control Panel:\x1b[0m  ${info.panelUrl}`)
      console.log(
        `  \x1b[33m➜\x1b[0m  \x1b[1mElectron / Tauri SDK:\x1b[0m  <script src="${info.url}/__uitune.js"></script>`
      )
      console.log(`  \x1b[90m➜\x1b[0m  \x1b[1mCursor / Claude MCP:\x1b[0m   npx uitune --mcp`)

      if (info.lanUrl) {
        console.log(`\n  \x1b[32m📱 Mobile Real-Device Live Sync (Scan QR on same Wi-Fi):\x1b[0m`)
        console.log(`     ${info.lanUrl}\n`)
        console.log(renderQrTerminal(info.lanUrl, '     '))
        console.log('')
      } else {
        console.log(
          `  \x1b[90mℹ  Tip: pass \`--host\` to print a LAN QR code for real iPhone / Android tuning.\x1b[0m\n`
        )
      }

      if (!noOpen) {
        if (openRemote || !targetUrl) openBrowser(info.panelUrl)
        else openBrowser(info.url)
      }
    } catch {
      console.log(text)
    }
    return
  }
  if (!text.startsWith('{"ready":true')) console.log(text)
})

function shutdown() {
  staticServer?.close()
  bridgeProc.kill('SIGTERM')
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
bridgeProc.on('exit', (code) => {
  staticServer?.close()
  process.exit(code ?? 0)
})
