#!/usr/bin/env node
// uitune CLI — Dev-time setup, real-time sync daemon (`uitune dev`), and MCP server (`uitune --mcp`)
// Workflow:
//   1. Integrate in code (`uitune/vite` in vite.config.ts, or `import 'uitune/client'` in dev entry)
//   2. Run your dev environment (`npm run dev`, or `uitune dev -- next dev`)
//   3. Dynamically tune UI in dev & auto-sync minimal 1-line diffs + HMR in real time

import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderQrTerminal } from '../scripts/qr.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(__dirname, '..')
const bridgeScript = resolve(
  pkgRoot,
  'scripts',
  existsSync(resolve(pkgRoot, 'scripts', 'bridge.mjs')) ? 'bridge.mjs' : 'packed/bridge.mjs'
)
const mcpScript = resolve(pkgRoot, 'scripts', 'mcp.mjs')

const rawArgs = process.argv.slice(2)
const dashDashIdx = rawArgs.indexOf('--')
const args = dashDashIdx >= 0 ? rawArgs.slice(0, dashDashIdx) : rawArgs
const childCmdArgs = dashDashIdx >= 0 ? rawArgs.slice(dashDashIdx + 1) : []

if (args.includes('--mcp') || args[0] === 'mcp') {
  const mcpArgs = args.filter((a, i) => !(i === 0 && a === 'mcp'))
  const child = spawn(process.execPath, [mcpScript, ...mcpArgs], { stdio: 'inherit' })
  child.on('exit', (code) => process.exit(code ?? 0))
  await new Promise(() => {})
}

if (args.includes('-h') || args.includes('--help')) {
  console.log(`uitune — Integrate in dev code, dynamically tune UI & real-time sync 1-line source diffs

Workflow:
  1. Integrate in code (dev-only, 0 bytes in production):
     • Vite / Tauri / Electron-Vite:  import uitune from 'uitune/vite'  ->  plugins: [uitune()]
     • Next.js / Webpack / Custom:    if (process.env.NODE_ENV === 'development') import('uitune/client')
  2. Start your dev environment:
     • Vite projects:                 npm run dev           (uitune runs automatically inside Vite!)
     • Next.js / Webpack / Custom:    npx uitune dev -- next dev   (or run \`npx uitune dev\` sidecar)

Commands & Options:
  uitune init [--write]          Detect project stack & print (or patch) dev-only code integration
  uitune dev [-- <dev-cmd...>]   Start the local real-time sync daemon for \`uitune/client\` projects
  uitune --mcp                   Run stdio MCP server for Claude Code, Cursor, or Antigravity
  --host                         Expose LAN IP + QR code for real iPhone / Android dev sync
  --port <number>                Local sync daemon port (default: 5390)
  --url <dev-server-url>         Optional upstream dev server URL for LAN QR proxy forwarding
  --no-open                      Do not automatically open browser window
  -v, --version                  Print version
  -h, --help                     Show this help`)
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

// `uitune init [--write]`: guide or auto-wire dev-only code integration
if (args[0] === 'init') {
  const targetDir = resolve(args.find((a, i) => i > 0 && !a.startsWith('-')) || '.')
  const shouldWrite = args.includes('--write')
  const viteFiles = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs']
  const foundVite = viteFiles.find((f) => existsSync(resolve(targetDir, f)))

  if (foundVite) {
    const full = resolve(targetDir, foundVite)
    const src = await readFile(full, 'utf8')
    if (src.includes('uitune')) {
      console.log(
        `\x1b[32m✓\x1b[0m uitune is already integrated in \x1b[1m${foundVite}\x1b[0m. Run \`npm run dev\` to start tuning!`
      )
      process.exit(0)
    }
    if (shouldWrite && /plugins\s*:\s*\[/.test(src)) {
      const patched =
        `import uitune from 'uitune/vite'\n` +
        src.replace(/plugins\s*:\s*\[/, 'plugins: [uitune(), ')
      await writeFile(full, patched, 'utf8')
      console.log(
        `\x1b[32m✓\x1b[0m Integrated \`uitune()\` into \x1b[1m${foundVite}\x1b[0m (dev-only, 0 bytes in production).`
      )
      console.log(
        `  Next: run \x1b[36mnpm run dev\x1b[0m and pick any element in your browser / Tauri / phone!`
      )
      process.exit(0)
    }
    console.log(
      `\n\x1b[32m●\x1b[0m Detected Vite project (\x1b[1m${foundVite}\x1b[0m) — add 2 lines (dev-only, 0B in prod):\n`
    )
    console.log(`  \x1b[36mimport uitune from 'uitune/vite'\x1b[0m`)
    console.log(`  export default defineConfig({`)
    console.log(`    plugins: [..., \x1b[36muitune()\x1b[0m]`)
    console.log(`  })\n`)
    console.log(
      `  (Tip: run \`npx uitune init --write\` to patch ${foundVite} automatically, then run \`npm run dev\`.)\n`
    )
    process.exit(0)
  }

  console.log(
    `\n\x1b[32m●\x1b[0m Integrate \x1b[1muitune\x1b[0m in your dev entry (Next.js / Webpack / Electron / Tauri):\n`
  )
  console.log(`  1. Add to your app entry (e.g. \`app/layout.tsx\` or \`src/main.tsx\`):`)
  console.log(
    `     \x1b[36mif (process.env.NODE_ENV === 'development') import('uitune/client')\x1b[0m\n`
  )
  console.log(`  2. Run your dev command with the uitune real-time sync daemon:`)
  console.log(
    `     \x1b[36mnpx uitune dev -- npm run dev\x1b[0m  (or run \`npx uitune dev\` in a second terminal)\n`
  )
  process.exit(0)
}

const isExplicitDevDaemon = args[0] === 'dev'
const scanArgs = isExplicitDevDaemon ? args.slice(1) : args
const flagValues = new Set(['--url', '--port'])
let dirArg = '.'
for (let i = 0; i < scanArgs.length; i++) {
  if (flagValues.has(scanArgs[i])) {
    i++
    continue
  }
  if (!scanArgs[i].startsWith('-')) {
    dirArg = scanArgs[i]
    break
  }
}

const projectDir = resolve(dirArg)
const bridgePort = Number(readFlag('--port', process.env.PORT || '5390'))
let targetUrl = readFlag('--url', '')
const exposeLan = args.includes('--host')
const noDetect = args.includes('--no-detect') || isExplicitDevDaemon || childCmdArgs.length > 0
const noOpen = args.includes('--no-open') || isExplicitDevDaemon
const token = process.env.UITUNE_BRIDGE_TOKEN || randomBytes(12).toString('hex')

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

if (!targetUrl && !noDetect) {
  const detected = await detectDevServer(new Set([bridgePort]))
  if (detected) {
    targetUrl = detected
  } else if (
    existsSync(resolve(projectDir, 'index.html')) &&
    !existsSync(resolve(projectDir, 'package.json'))
  ) {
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

let userDevProc = null
if (childCmdArgs.length > 0) {
  userDevProc = spawn(childCmdArgs[0], childCmdArgs.slice(1), {
    cwd: projectDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, UITUNE_BRIDGE_PORT: String(bridgePort) }
  })
  userDevProc.on('exit', (code) => {
    staticServer?.close()
    bridgeProc.kill('SIGTERM')
    process.exit(code ?? 0)
  })
}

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
        `\n\x1b[32m●\x1b[0m \x1b[1muitune\x1b[0m real-time sync daemon ready for \x1b[1m${info.project}\x1b[0m (${info.url})\n`
      )
      console.log(
        `  \x1b[36m➜\x1b[0m  \x1b[1mCode Integration:\x1b[0m     \`uitune/vite\` or \`import 'uitune/client'\` (dev-only)`
      )
      console.log(`  \x1b[90m➜\x1b[0m  \x1b[1mCursor / Claude MCP:\x1b[0m  npx uitune --mcp`)

      if (info.lanUrl) {
        console.log(`\n  \x1b[32m📱 Mobile Real-Device LAN Sync (Same Wi-Fi):\x1b[0m`)
        console.log(`     ${info.lanUrl}\n`)
        console.log(renderQrTerminal(info.lanUrl, '     '))
        console.log('')
      } else if (exposeLan && info.lanIp) {
        console.log(`\n  \x1b[32m📱 LAN Sync Daemon Active (${info.lanIp}:${info.port}):\x1b[0m`)
        console.log(
          `     Open your app's own LAN dev URL on mobile (e.g. \`next dev -H 0.0.0.0\`), or pass \`--url http://localhost:3000\` to print a proxied QR code.\n`
        )
      } else {
        console.log(
          `  \x1b[90mℹ  Tip: pass \`--host --url <local-dev-url>\` (or \`vite --host\`) for LAN mobile QR pairing.\x1b[0m\n`
        )
      }

      if (!noOpen && targetUrl) {
        openBrowser(info.url)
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
  userDevProc?.kill('SIGTERM')
  bridgeProc.kill('SIGTERM')
  process.exit(0)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
bridgeProc.on('exit', (code) => {
  staticServer?.close()
  userDevProc?.kill('SIGTERM')
  process.exit(code ?? 0)
})
