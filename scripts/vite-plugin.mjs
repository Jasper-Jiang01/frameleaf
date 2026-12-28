// Frameleaf Zero-Dependency Vite Plugin (`import frameleaf from 'frameleaf/vite'`)
// Injects the In-Page Floating Visual HUD into your running Vite dev server and mounts
// the full Frameleaf Studio under `/__frameleaf/` — dev-only (`apply: 'serve'`), zero prod impact.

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

export function frameleaf(options = {}) {
  let bridgeInfo = null
  let bridgeProc = null
  const token = options.token || randomBytes(16).toString('hex')
  const hasBuiltStudio = existsSync(resolve(distDir, 'index.html'))

  return {
    name: 'vite-plugin-frameleaf',
    apply: 'serve',
    configureServer(server) {
      const projectRoot = server.config.root || process.cwd()

      if (hasBuiltStudio) {
        server.middlewares.use('/__frameleaf', async (req, res, next) => {
          try {
            const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
            const cleanPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '')
            let filePath = resolve(distDir, cleanPath || 'index.html')
            if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
              res.statusCode = 403
              res.end('Forbidden')
              return
            }
            try {
              const info = await stat(filePath)
              if (info.isDirectory()) filePath = resolve(filePath, 'index.html')
            } catch {
              filePath = resolve(distDir, 'index.html')
            }
            let data = await readFile(filePath)
            const ext = extname(filePath).toLowerCase()
            if (ext === '.html') {
              let html = data.toString('utf8')
              html = html
                .replace(/(src|href)="\/(?!\/)/g, '$1="/__frameleaf/')
                .replace('</head>', '<base href="/__frameleaf/" /></head>')
              data = Buffer.from(html, 'utf8')
            }
            res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream')
            res.statusCode = 200
            res.end(data)
          } catch {
            next()
          }
        })
      }

      const startBridge = (viteOrigin) => {
        if (bridgeProc) return
        const bridgePort = options.port ?? 0
        const args = [bridgeScript, projectRoot, '--port', String(bridgePort)]
        if (viteOrigin) args.push('--url', viteOrigin)
        bridgeProc = spawn(process.execPath, args, {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, FRAMELEAF_BRIDGE_TOKEN: token }
        })
        let buf = ''
        bridgeProc.stdout.on('data', (chunk) => {
          buf += String(chunk)
          const line = buf.split('\n')[0]
          if (!bridgeInfo && line.includes('"ready":true')) {
            try {
              bridgeInfo = JSON.parse(line)
              if (!options.silent) {
                const studioHint = hasBuiltStudio ? ' (Studio at /__frameleaf/)' : ''
                server.config.logger.info(
                  `  \x1b[32m➜\x1b[0m  \x1b[1mFrameleaf:\x1b[0m In-page visual HUD active${studioHint}`
                )
              }
            } catch {
              // Ignore parse failure
            }
          }
        })
      }

      if (server.httpServer) {
        server.httpServer.once('listening', () => {
          const addr = server.httpServer?.address()
          const port =
            typeof addr === 'object' && addr ? addr.port : server.config.server.port || 5173
          const protocol = server.config.server.https ? 'https' : 'http'
          startBridge(`${protocol}://localhost:${port}`)
        })
        server.httpServer.once('close', () => {
          bridgeProc?.kill('SIGTERM')
          bridgeProc = null
        })
      } else {
        startBridge('')
      }
    },
    transformIndexHtml(html) {
      if (!bridgeInfo) return html
      const studioUrl = hasBuiltStudio
        ? `/__frameleaf/?bridge=${encodeURIComponent(bridgeInfo.url)}&token=${encodeURIComponent(bridgeInfo.token)}`
        : ''
      const cfg = JSON.stringify({
        bridgeUrl: bridgeInfo.url,
        token: bridgeInfo.token,
        studioUrl
      })
      return {
        html,
        tags: [
          {
            tag: 'script',
            children: `window.__FRAMELEAF_HUD__=${cfg};`,
            injectTo: 'head'
          },
          {
            tag: 'script',
            attrs: { src: `${bridgeInfo.url}/__frameleaf_overlay.js`, defer: true },
            injectTo: 'body'
          }
        ]
      }
    }
  }
}

export default frameleaf
