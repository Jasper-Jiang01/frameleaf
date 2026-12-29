// uitune Zero-Dependency Vite Plugin (`import uitune from 'uitune/vite'`)
// Integrate once in `vite.config.ts` to enable real-time visual UI tuning & 1-line source sync
// inside your running dev environment across Web, Tauri + Vite, Electron-Vite, and Mobile LAN.
// - Strict dev-only (`apply: 'serve'`): 0 bytes shipped in production builds (`vite build`).
// - Mounts `/__uitune*` HTTP & `/__uitune_ws` WebSocket directly on Vite's own dev server (same-origin!).
// - Lexically stamps JSX/Vue/Svelte/Astro start tags with `data-uitune-src="src/Card.tsx:17:5"`
//   via VLQ source-map line+column lookup while skipping JS strings, comments, and template literals.

import { existsSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { connect as netConnect } from 'node:net'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const bridgeScript = resolve(
  __dirname,
  existsSync(resolve(__dirname, 'bridge.mjs')) ? 'bridge.mjs' : 'packed/bridge.mjs'
)

const INTRINSIC_TAGS = new Set([
  'div',
  'button',
  'span',
  'p',
  'a',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'img',
  'input',
  'textarea',
  'select',
  'label',
  'form',
  'svg'
])

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
])

const JSX_PRECEDING_KEYWORDS = new Set([
  'return',
  'yield',
  'await',
  'case',
  'throw',
  'default',
  'else',
  'in',
  'of',
  'typeof',
  'void',
  'delete'
])

const B64_VLQ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function detectLanIp() {
  const nets = networkInterfaces()
  for (const list of Object.values(nets)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address
    }
  }
  return ''
}

function buildSourceMapPosLookup(mappings) {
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
        segs.push([genCol, origLine + 1, origCol + 1])
      } else if (vals.length >= 1) {
        genCol += vals[0]
      }
    }
    table[l] = segs
  }
  void sourceIdx
  void nameIdx
  return (genLine1Based, genCol0Based) => {
    const segs = table[genLine1Based - 1]
    if (!segs || !segs.length) return { line: genLine1Based, col: genCol0Based + 1 }
    let best = segs[0]
    for (let k = 0; k < segs.length; k++) {
      if (segs[k][0] <= genCol0Based) best = segs[k]
      else break
    }
    const deltaCol = Math.max(0, genCol0Based - best[0])
    return { line: best[1], col: best[2] + deltaCol }
  }
}

function createPosResolver(code, combinedMap) {
  const lineStarts = [0]
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) lineStarts.push(i + 1)
  }
  const origLookup = buildSourceMapPosLookup(combinedMap?.mappings)
  return (offset) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      if (lineStarts[mid] <= offset) lo = mid + 1
      else hi = mid - 1
    }
    const genLine = hi + 1
    const genCol = offset - lineStarts[hi]
    if (!origLookup) return { line: genLine, col: genCol + 1 }
    return origLookup(genLine, genCol)
  }
}

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$'
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9') || ch === '-' || ch === '.' || ch === ':'
}

function canStartJsxAt(code, ltIdx, minBound) {
  let p = ltIdx - 1
  while (p >= minBound && /\s/.test(code[p])) p--
  if (p < minBound) return true
  const prev = code[p]
  if ('([{:?,;=!&|>+-*%~^'.includes(prev)) return true
  if (isIdentPart(prev)) {
    let kwEnd = p + 1
    while (p >= minBound && isIdentStart(code[p])) p--
    const word = code.slice(p + 1, kwEnd)
    return JSX_PRECEDING_KEYWORDS.has(word)
  }
  return false
}

// Stamp HTML-like template regions (Vue <template>, Svelte, Astro body) while skipping
// comments, <script>/<style> blocks, quoted attribute values, and {...} JS expressions.
function collectTemplateInsertions(code, startLimit, endLimit, relPath, posAt) {
  const insertions = []
  let i = startLimit

  const scanJsExpr = (fromIdx) => {
    let depth = 1
    let k = fromIdx
    while (k < endLimit && depth > 0) {
      const ch = code[k]
      if (ch === '"' || ch === "'") {
        const q = ch
        k++
        while (k < endLimit) {
          if (code[k] === '\\') k += 2
          else if (code[k++] === q) break
        }
      } else if (ch === '`') {
        k++
        while (k < endLimit) {
          if (code[k] === '\\') k += 2
          else if (code[k] === '$' && code[k + 1] === '{') {
            k = scanJsExpr(k + 2)
          } else if (code[k++] === '`') break
        }
      } else if (ch === '/' && code[k + 1] === '/') {
        k += 2
        while (k < endLimit && code[k] !== '\n') k++
      } else if (ch === '/' && code[k + 1] === '*') {
        const end = code.indexOf('*/', k + 2)
        k = end < 0 ? endLimit : end + 2
      } else if (ch === '{') {
        depth++
        k++
      } else if (ch === '}') {
        depth--
        k++
      } else {
        k++
      }
    }
    return k
  }

  while (i < endLimit) {
    if (code[i] === '{') {
      i = scanJsExpr(i + 1)
      continue
    }
    if (code.startsWith('<!--', i)) {
      const end = code.indexOf('-->', i + 4)
      i = end < 0 ? endLimit : end + 3
      continue
    }
    if (code[i] === '<' && isIdentStart(code[i + 1] || '')) {
      const tagStart = i
      let nEnd = i + 1
      while (nEnd < endLimit && isIdentPart(code[nEnd])) nEnd++
      const tagName = code.slice(i + 1, nEnd)
      const boundary = code[nEnd] || ''
      if (boundary && !/[\s/>]/.test(boundary)) {
        i = nEnd
        continue
      }
      // Scan to end of opening tag `>`, skipping quoted attributes and `{...}` expressions
      let k = nEnd
      let hasExistingStamp = false
      while (k < endLimit) {
        const c = code[k]
        if (c === '"' || c === "'") {
          const q = c
          k++
          while (k < endLimit) {
            if (code[k] === '\\') k += 2
            else if (code[k++] === q) break
          }
        } else if (c === '{') {
          k = scanJsExpr(k + 1)
        } else if (c === '>') {
          break
        } else {
          if (code.startsWith('data-uitune-src=', k)) hasExistingStamp = true
          k++
        }
      }
      if (k < endLimit && code[k] === '>') {
        if (INTRINSIC_TAGS.has(tagName) && !hasExistingStamp) {
          const pos = posAt(tagStart)
          insertions.push({
            at: nEnd,
            attr: ` data-uitune-src="${relPath}:${pos.line}:${pos.col}"`
          })
        }
        // Skip raw <script> / <style> blocks inside Svelte/HTML templates
        if ((tagName === 'script' || tagName === 'style') && code[k - 1] !== '/') {
          const closeIdx = code.indexOf(`</${tagName}`, k + 1)
          i = closeIdx < 0 ? endLimit : closeIdx + tagName.length + 3
          continue
        }
        i = k + 1
        continue
      }
    }
    i++
  }
  return insertions
}

// Lexically scan JSX / TSX modules: skips comments, single/double-quoted strings, and template
// literals so `"<div>Hello</div>"` in JS code is NEVER corrupted, while stamping every real JSX
// intrinsic opening tag (including JSX nested inside props or template expressions).
function collectJsxInsertions(code, endLimit, relPath, posAt) {
  const insertions = []

  function scanJs(startIdx, stopOnCloseBrace) {
    let i = startIdx
    let braceDepth = 0
    while (i < endLimit) {
      const ch = code[i]
      if (ch === '"' || ch === "'") {
        const q = ch
        i++
        while (i < endLimit) {
          if (code[i] === '\\') i += 2
          else if (code[i++] === q) break
        }
        continue
      }
      if (ch === '`') {
        i++
        while (i < endLimit) {
          if (code[i] === '\\') i += 2
          else if (code[i] === '$' && code[i + 1] === '{') {
            i = scanJs(i + 2, true)
          } else if (code[i++] === '`') {
            break
          }
        }
        continue
      }
      if (ch === '/' && code[i + 1] === '/') {
        i += 2
        while (i < endLimit && code[i] !== '\n') i++
        continue
      }
      if (ch === '/' && code[i + 1] === '*') {
        const end = code.indexOf('*/', i + 2)
        i = end < 0 ? endLimit : end + 2
        continue
      }
      if (ch === '{') {
        braceDepth++
        i++
        continue
      }
      if (ch === '}') {
        if (braceDepth > 0) {
          braceDepth--
          i++
          continue
        }
        if (stopOnCloseBrace) return i + 1
        i++
        continue
      }
      if (ch === '<' && canStartJsxAt(code, i, 0)) {
        const afterJsx = tryScanJsxElement(i)
        if (afterJsx > i) {
          i = afterJsx
          continue
        }
      }
      i++
    }
    return i
  }

  function tryScanJsxElement(ltIdx) {
    // JSX Fragment `<> ... </>`
    if (code[ltIdx + 1] === '>') {
      return scanJsxChildren(ltIdx + 2)
    }
    const first = code[ltIdx + 1] || ''
    if (!isIdentStart(first)) return -1
    let nEnd = ltIdx + 1
    while (nEnd < endLimit && isIdentPart(code[nEnd])) nEnd++
    const tagName = code.slice(ltIdx + 1, nEnd)
    const nextCh = code[nEnd] || ''
    if (!nextCh || !/[\s/>]/.test(nextCh)) return -1

    // Scan JSX attributes up to matching `>` or `/>`
    let k = nEnd
    let hasExistingStamp = false
    const pendingBefore = insertions.length
    while (k < endLimit) {
      const c = code[k]
      if (c === '"' || c === "'") {
        const q = c
        k++
        while (k < endLimit) {
          if (code[k] === '\\') k += 2
          else if (code[k++] === q) break
        }
      } else if (c === '{') {
        k = scanJs(k + 1, true)
      } else if (c === '>') {
        break
      } else if (c === '<' || c === ';' || c === ')') {
        // Not a valid JSX opening tag (e.g. comparison expression `a < b`) — roll back nested
        insertions.length = pendingBefore
        return -1
      } else {
        if (code.startsWith('data-uitune-src=', k)) hasExistingStamp = true
        k++
      }
    }
    if (k >= endLimit || code[k] !== '>') {
      insertions.length = pendingBefore
      return -1
    }

    const selfClosing = code[k - 1] === '/'
    if (INTRINSIC_TAGS.has(tagName) && !hasExistingStamp) {
      const pos = posAt(ltIdx)
      insertions.push({
        at: nEnd,
        attr: ` data-uitune-src="${relPath}:${pos.line}:${pos.col}"`
      })
    }

    if (selfClosing || VOID_TAGS.has(tagName)) {
      return k + 1
    }
    return scanJsxChildren(k + 1)
  }

  function scanJsxChildren(fromIdx) {
    let k = fromIdx
    while (k < endLimit) {
      const ch = code[k]
      if (ch === '{') {
        k = scanJs(k + 1, true)
        continue
      }
      if (ch === '<') {
        if (code[k + 1] === '/') {
          const closeGt = code.indexOf('>', k + 2)
          return closeGt < 0 ? endLimit : closeGt + 1
        }
        const nested = tryScanJsxElement(k)
        if (nested > k) {
          k = nested
          continue
        }
      }
      k++
    }
    return k
  }

  scanJs(0, false)
  insertions.sort((a, b) => a.at - b.at)
  return insertions
}

export function stampSourceLocations(code, relPath, isVueOrTemplate, combinedMap, ext = '') {
  const posAt = createPosResolver(code, combinedMap)
  let insertions = []

  if (isVueOrTemplate || /\.(vue|svelte|astro|html?)$/i.test(ext || relPath)) {
    let startLimit = 0
    let endLimit = code.length
    if ((ext || relPath).endsWith('.vue')) {
      const tStart = code.indexOf('<template')
      const tEnd = code.lastIndexOf('</template>')
      if (tStart < 0 || tEnd <= tStart) return null
      const openEnd = code.indexOf('>', tStart)
      if (openEnd < 0 || openEnd >= tEnd) return null
      startLimit = openEnd + 1
      endLimit = tEnd
    } else if ((ext || relPath).endsWith('.astro')) {
      const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(code)
      if (fm) startLimit = fm[0].length
    }
    insertions = collectTemplateInsertions(code, startLimit, endLimit, relPath, posAt)
  } else {
    insertions = collectJsxInsertions(code, code.length, relPath, posAt)
  }

  if (!insertions.length) return null

  let out = ''
  let lastIdx = 0
  for (const ins of insertions) {
    if (ins.at < lastIdx) continue
    out += code.slice(lastIdx, ins.at) + ins.attr
    lastIdx = ins.at
  }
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
  let svelteKit = false
  const token = options.token || randomBytes(12).toString('hex')

  return {
    name: 'vite-plugin-uitune',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) {
      projectRoot = resolve(config.root || process.cwd(), options.sourceRoot || '.')
      svelteKit = !!config.plugins?.some((p) => p.name?.startsWith('vite-plugin-sveltekit-'))
    },
    transform(code, id, context) {
      const [cleanId, query] = id.split('?')
      // SvelteKit renders its own HTML without calling transformIndexHtml.
      if (svelteKit && !context?.ssr && cleanId.endsWith('/vite/dist/client/client.mjs')) {
        const config = JSON.stringify({
          bridgeUrl: '/__uitune',
          autoSync: options.autoSync,
          startInPick: options.startInPick
        })
        return {
          code: `${code}
          if(typeof document !== 'undefined' && !window.__uituneActive){
            window.__UITUNE__ = ${config}
            const probe = document.createElement('script')
            probe.src = '/__uitune.js'
            document.head.append(probe)
          }`,
          map: null
        }
      }
      // Vite asset modules contain generated JS strings, not template source.
      if (
        options.stampSource === false ||
        /(?:^|&)(?:raw|url|worker|sharedworker|inline|type|vue|svelte)(?:=|&|$)/.test(query || '')
      )
        return null
      if (
        cleanId.includes('node_modules') ||
        cleanId.includes('/.svelte-kit/') ||
        cleanId.startsWith('\0') ||
        !/\.(tsx|jsx|vue|svelte|astro)$/i.test(cleanId)
      ) {
        return null
      }
      const rel = relative(projectRoot, cleanId).split(sep).join('/')
      if (rel.startsWith('..')) return null
      const combinedMap =
        typeof this?.getCombinedSourcemap === 'function' ? this.getCombinedSourcemap() : null
      const isTemplate = /\.(vue|svelte|astro)$/i.test(cleanId)
      return stampSourceLocations(code, rel, isTemplate, combinedMap, cleanId)
    },
    configureServer(server) {
      const exposeLan = Boolean(options.host || server.config?.server?.host)
      hasViteHttpServer = Boolean(server.httpServer && server.middlewares)

      const startBridge = (viteOrigin) => {
        if (bridgeProc) return
        const bridgePort = options.port ?? 0
        const args = [bridgeScript, projectRoot, '--port', String(bridgePort)]
        if (viteOrigin) args.push('--url', viteOrigin)
        // In same-origin Vite middleware mode, keep internal bridge process strictly loopback-only!
        if (exposeLan && !hasViteHttpServer) args.push('--host')

        bridgeReady = new Promise((resolveReady) => {
          const timer = setTimeout(resolveReady, 3000)
          bridgeProc = spawn(process.execPath, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, UITUNE_BRIDGE_TOKEN: token, UITUNE_VITE_HMR: '1' }
          })
          let buf = ''
          bridgeProc.stdout.on('data', (chunk) => {
            buf += String(chunk)
            const line = buf.split('\n')[0]
            if (!bridgeInfo && line.includes('"ready":true')) {
              try {
                bridgeInfo = JSON.parse(line)
                const lan = bridgeInfo.lanIp || detectLanIp()
                if (exposeLan && lan && viteOrigin) {
                  const u = new URL(viteOrigin)
                  viteLanOriginUrl = `${u.protocol}//${lan}:${u.port}/`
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
