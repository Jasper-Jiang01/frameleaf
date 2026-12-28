// uitune Zero-Dependency Vite Plugin (`import uitune from 'uitune/vite'`)
// Works out of the box across Vite Web, Tauri + Vite, Electron-Vite, and Mobile LAN dev!
// - Dev-only (`apply: 'serve'`): zero bytes added to production builds.
// - Stamps intrinsic DOM tags with `data-uitune-src="src/Card.tsx:17"` for 100% deterministic
//   minimal-diff writeback even when multiple buttons share identical Tailwind classes.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const bridgeScript = resolve(__dirname, 'bridge.mjs')

const INTRINSIC_TAG_RE =
  /(?<![.\w<:/])<(div|button|span|p|a|section|article|header|footer|main|nav|aside|h[1-6]|ul|ol|li|img|input|textarea|select|label|form| badge)(?=(\s[^>]*>|>))/g

function stampSourceLocations(code, relPath, isVue) {
  let startLimit = 0
  let endLimit = code.length
  if (isVue) {
    const tStart = code.indexOf('<template')
    const tEnd = code.lastIndexOf('</template>')
    if (tStart < 0 || tEnd <= tStart) return null
    startLimit = code.indexOf('>', tStart) + 1
    endLimit = tEnd
  }

  // Precompute newline offsets for fast O(log N) line lookup
  const lineStarts = [0]
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) lineStarts.push(i + 1)
  }
  const lineAt = (offset) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      if (lineStarts[mid] <= offset) lo = mid + 1
      else hi = mid - 1
    }
    return hi + 1
  }

  let out = ''
  let lastIdx = 0
  let changed = false
  INTRINSIC_TAG_RE.lastIndex = startLimit

  let m
  while ((m = INTRINSIC_TAG_RE.exec(code)) !== null) {
    if (m.index >= endLimit) break
    const afterTag = code.slice(m.index, Math.min(endLimit, m.index + 240))
    if (afterTag.includes('data-uitune-src=')) continue
    const insertAt = m.index + 1 + m[1].length
    const line = lineAt(m.index)
    out += code.slice(lastIdx, insertAt) + ` data-uitune-src="${relPath}:${line}"`
    lastIdx = insertAt
    changed = true
  }

  if (!changed) return null
  out += code.slice(lastIdx)
  return { code: out, map: null }
}

export function uitune(options = {}) {
  let bridgeInfo = null
  let bridgeProc = null
  let bridgeReady = null
  let projectRoot = process.cwd()
  const token = options.token || randomBytes(12).toString('hex')

  return {
    name: 'vite-plugin-uitune',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) {
      projectRoot = config.root || process.cwd()
    },
    transform(code, id) {
      if (options.stampSource === false) return null
      const cleanId = id.split('?')[0]
      if (
        cleanId.includes('node_modules') ||
        cleanId.startsWith('\0') ||
        !/\.(tsx|jsx|vue|svelte|astro)$/i.test(cleanId)
      ) {
        return null
      }
      const rel = relative(projectRoot, cleanId).split(sep).join('/')
      if (rel.startsWith('..')) return null
      return stampSourceLocations(code, rel, cleanId.endsWith('.vue'))
    },
    configureServer(server) {
      const exposeLan = Boolean(options.host || server.config.server.host)

      const startBridge = (viteOrigin) => {
        if (bridgeProc) return
        const bridgePort = options.port ?? 0
        const args = [bridgeScript, projectRoot, '--port', String(bridgePort)]
        if (viteOrigin) args.push('--url', viteOrigin)
        if (exposeLan) args.push('--host')

        bridgeReady = new Promise((resolveReady) => {
          const timer = setTimeout(resolveReady, 3000)
          bridgeProc = spawn(process.execPath, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, UITUNE_BRIDGE_TOKEN: token }
          })
          let buf = ''
          bridgeProc.stdout.on('data', (chunk) => {
            buf += String(chunk)
            const line = buf.split('\n')[0]
            if (!bridgeInfo && line.includes('"ready":true')) {
              try {
                bridgeInfo = JSON.parse(line)
                if (!options.silent) {
                  server.config.logger.info(
                    `  \x1b[32m➜\x1b[0m  \x1b[1muitune:\x1b[0m Alt+Click any element to tune · Remote Console: \x1b[36m${bridgeInfo.panelUrl}\x1b[0m`
                  )
                }
              } catch {}
              clearTimeout(timer)
              resolveReady()
            }
          })
          bridgeProc.once('exit', () => {
            clearTimeout(timer)
            resolveReady()
          })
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
          bridgeReady = null
        })
      } else {
        startBridge('')
      }
    },
    async transformIndexHtml(html) {
      if (!bridgeInfo && bridgeReady) await bridgeReady
      if (!bridgeInfo) return html
      const cfg = JSON.stringify({
        bridgeUrl: bridgeInfo.url,
        token: bridgeInfo.token,
        panelUrl: bridgeInfo.panelUrl,
        mobileUrl: bridgeInfo.lanUrl || ''
      })
      return {
        html,
        tags: [
          {
            tag: 'script',
            children: `window.__UITUNE__=${cfg};`,
            injectTo: 'head'
          },
          {
            tag: 'script',
            attrs: { src: `${bridgeInfo.url}/__uitune.js`, defer: true },
            injectTo: 'body'
          }
        ]
      }
    }
  }
}

export default uitune
