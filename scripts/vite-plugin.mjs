// uitune Zero-Dependency Vite Plugin (`import uitune from 'uitune/vite'`)
// Integrate once in `vite.config.ts` to enable real-time visual UI tuning & 1-line source sync
// inside your running dev environment across Web, Tauri + Vite, Electron-Vite, and Mobile LAN.
// - Strict dev-only (`apply: 'serve'`): 0 bytes shipped in production builds (`vite build`).
// - Mounts `/__uitune*` HTTP & `/__uitune_ws` WebSocket directly on Vite's own dev server (same-origin!).
// - Stamps intrinsic JSX/Vue tags with `data-uitune-src="src/Card.tsx:17"` via source-map VLQ lookup.

import { request as httpRequest } from 'node:http'
import { connect as netConnect } from 'node:net'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const bridgeScript = resolve(__dirname, 'bridge.mjs')

const INTRINSIC_TAG_RE =
  /(?<![.\w<:/])<(div|button|span|p|a|section|article|header|footer|main|nav|aside|h[1-6]|ul|ol|li|img|input|textarea|select|label|form)(?=(\s[^>]*>|>))/g

const B64_VLQ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function buildSourceMapLineLookup(mappings) {
  if (!mappings || typeof mappings !== 'string') return null
  const lines = mappings.split(';')
  const table = new Array(lines.length)
  let origLine = 0
  let sourceIdx = 0
  let origCol = 0
  let nameIdx = 0
  for (let l = 0; l < lines.length; l++) {
    const lineStr = lines[l]
    const segs = []
    let genCol = 0
    let i = 0
    while (i < lineStr.length) {
      if (lineStr.charCodeAt(i) === 44) {
        i++
        continue
      }
      const vals = []
      while (i < lineStr.length && lineStr.charCodeAt(i) !== 44) {
        let res = 0
        let shift = 0
        let cont = true
        while (cont && i < lineStr.length) {
          const digit = B64_VLQ.indexOf(lineStr[i++])
          if (digit < 0) break
          cont = (digit & 32) !== 0
          res += (digit & 31) << shift
          shift += 5
        }
        vals.push(res & 1 ? -(res >>> 1) || 0 : res >>> 1)
      }
      if (vals.length >= 4) {
        genCol += vals[0]
        sourceIdx += vals[1]
        origLine += vals[2]
        origCol += vals[3]
        if (vals.length >= 5) nameIdx += vals[4]
        segs.push([genCol, origLine + 1])
      } else if (vals.length >= 1) {
        genCol += vals[0]
      }
    }
    table[l] = segs
  }
  void sourceIdx
  void origCol
  void nameIdx
  return (genLine1Based, genCol0Based) => {
    const segs = table[genLine1Based - 1]
    if (!segs || !segs.length) return genLine1Based
    let best = segs[0][1]
    for (let k = 0; k < segs.length; k++) {
      if (segs[k][0] <= genCol0Based) best = segs[k][1]
      else break
    }
    return best
  }
}

function stampSourceLocations(code, relPath, isVue, combinedMap) {
  let startLimit = 0
  let endLimit = code.length
  if (isVue) {
    const tStart = code.indexOf('<template')
    const tEnd = code.lastIndexOf('</template>')
    if (tStart < 0 || tEnd <= tStart) return null
    startLimit = code.indexOf('>', tStart) + 1
    endLimit = tEnd
  }

  const lineStarts = [0]
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) lineStarts.push(i + 1)
  }
  const origLookup = buildSourceMapLineLookup(combinedMap?.mappings)
  const lineAt = (offset) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      if (lineStarts[mid] <= offset) lo = mid + 1
      else hi = mid - 1
    }
    const genLine = hi + 1
    if (!origLookup) return genLine
    const genCol = offset - lineStarts[hi]
    return origLookup(genLine, genCol)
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
  let hasViteHttpServer = false
  let viteOriginUrl = ''
  let viteLanOriginUrl = ''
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
      const combinedMap =
        typeof this?.getCombinedSourcemap === 'function' ? this.getCombinedSourcemap() : null
      return stampSourceLocations(code, rel, cleanId.endsWith('.vue'), combinedMap)
    },
    configureServer(server) {
      const exposeLan = Boolean(options.host || server.config?.server?.host)
      hasViteHttpServer = Boolean(server.httpServer && server.middlewares)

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
                if (exposeLan && bridgeInfo.lanIp && viteOrigin) {
                  const u = new URL(viteOrigin)
                  viteLanOriginUrl = `${u.protocol}//${bridgeInfo.lanIp}:${u.port}/`
                }
                if (!options.silent && server.config?.logger) {
                  server.config.logger.info(
                    `  \x1b[32m➜\x1b[0m  \x1b[1muitune:\x1b[0m Live real-time UI sync active (Alt+Click or Pick in page)`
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

      // Mount same-origin `/__uitune*` HTTP forwarding directly on Vite's dev middleware
      if (server.middlewares) {
        server.middlewares.use(async (req, res, next) => {
          const reqUrl = req.url || ''
          if (
            reqUrl !== '/__uitune.js' &&
            !reqUrl.startsWith('/__uitune.js?') &&
            !reqUrl.startsWith('/__uitune/')
          ) {
            return next()
          }
          if (!bridgeInfo && bridgeReady) await bridgeReady
          const targetPort = bridgeInfo?.port
          if (!targetPort) return next()

          const proxyReq = httpRequest(
            {
              hostname: '127.0.0.1',
              port: targetPort,
              path: reqUrl,
              method: req.method,
              headers: { ...req.headers, host: `127.0.0.1:${targetPort}` }
            },
            (proxyRes) => {
              res.writeHead(proxyRes.statusCode || 200, proxyRes.headers)
              proxyRes.pipe(res)
            }
          )
          proxyReq.on('error', () => {
            if (!res.headersSent) res.writeHead(502)
            res.end('uitune dev bridge unavailable')
          })
          req.pipe(proxyReq)
        })
      }

      if (server.httpServer) {
        // Forward `/__uitune_ws` WebSocket upgrades directly to the local uitune bridge without touching Vite HMR WS
        server.httpServer.on('upgrade', async (req, socket, head) => {
          const reqUrl = req.url || ''
          if (!reqUrl.startsWith('/__uitune_ws')) return
          if (!bridgeInfo && bridgeReady) await bridgeReady
          const targetPort = bridgeInfo?.port
          if (!targetPort) {
            socket.destroy()
            return
          }
          const upstream = netConnect(targetPort, '127.0.0.1', () => {
            let raw = `${req.method || 'GET'} ${reqUrl} HTTP/${req.httpVersion || '1.1'}\r\n`
            for (let i = 0; i < req.rawHeaders.length; i += 2) {
              const k = req.rawHeaders[i]
              const v =
                k.toLowerCase() === 'host' ? `127.0.0.1:${targetPort}` : req.rawHeaders[i + 1]
              raw += `${k}: ${v}\r\n`
            }
            raw += '\r\n'
            upstream.write(raw)
            if (head?.length) upstream.write(head)
            upstream.pipe(socket)
            socket.pipe(upstream)
          })
          upstream.on('error', () => socket.destroy())
          socket.on('error', () => upstream.destroy())
        })

        server.httpServer.once('listening', () => {
          const addr = server.httpServer?.address()
          const port =
            typeof addr === 'object' && addr ? addr.port : server.config?.server?.port || 5173
          const protocol = server.config?.server?.https ? 'https' : 'http'
          viteOriginUrl = `${protocol}://localhost:${port}`
          startBridge(viteOriginUrl)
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
      const sameOrigin = hasViteHttpServer && Boolean(viteOriginUrl)
      const cfg = JSON.stringify({
        bridgeUrl: sameOrigin ? '/__uitune' : bridgeInfo.url,
        token: bridgeInfo.token,
        mobileUrl: viteLanOriginUrl || bridgeInfo.lanUrl || '',
        ...(options.startInPick !== undefined ? { startInPick: Boolean(options.startInPick) } : {}),
        ...(options.autoSync !== undefined ? { autoSync: Boolean(options.autoSync) } : {})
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
            attrs: {
              src: sameOrigin ? '/__uitune.js' : `${bridgeInfo.url}/__uitune.js`,
              defer: true
            },
            injectTo: 'body'
          }
        ]
      }
    }
  }
}

export default uitune
