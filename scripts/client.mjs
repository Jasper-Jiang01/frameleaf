// uitune Dev-Only Client SDK (`import 'uitune/client'`)
// Integrate once in your app entry (Next.js, Webpack, Rspack, Tauri, Electron, or custom dev setups).
// Automatically becomes a 0-effect no-op in SSR and production environments.

const PRIVATE_HOST_RE =
  /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|.*\.local)$/i

function isDevEnvironment() {
  try {
    if (typeof process !== 'undefined' && process?.env?.NODE_ENV === 'production') {
      return false
    }
  } catch {}
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  const proto = window.location?.protocol || ''
  if (/^(tauri|app|electron|capacitor|ionic|file):$/i.test(proto)) return true
  const host = window.location?.hostname || ''
  return PRIVATE_HOST_RE.test(host)
}

let explicitConfigured = false

export function initUitune(options = {}) {
  explicitConfigured = true
  if (!isDevEnvironment()) return false
  if (window.__uituneActive || document.getElementById('__uitune_client_loader')) return true

  const port = options.port || window.__UITUNE_PORT__ || 5390
  const host =
    options.host ||
    (window.location?.hostname && PRIVATE_HOST_RE.test(window.location.hostname)
      ? window.location.hostname
      : '127.0.0.1')
  const proto = window.location?.protocol === 'https:' && options.https ? 'https:' : 'http:'
  const bridgeUrl = (options.bridgeUrl || `${proto}//${host}:${port}`).replace(/\/+$/, '')

  if (options.token || options.startInPick !== undefined || options.lang) {
    window.__UITUNE__ = {
      bridgeUrl,
      ...(options.token ? { token: options.token } : {}),
      ...(options.startInPick !== undefined ? { startInPick: Boolean(options.startInPick) } : {}),
      ...(options.lang ? { lang: options.lang } : {}),
      ...window.__UITUNE__
    }
  }

  const inject = () => {
    if (window.__uituneActive || document.getElementById('__uitune_client_loader')) return
    const script = document.createElement('script')
    script.id = '__uitune_client_loader'
    script.src = `${bridgeUrl}/__uitune.js`
    script.defer = true
    script.onerror = () => {
      console.info(
        `[uitune] Dev probe waiting for local sync daemon at ${bridgeUrl} — run \`npx uitune dev\` alongside your dev server.`
      )
    }
    ;(document.head || document.documentElement).appendChild(script)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inject, { once: true })
  } else {
    inject()
  }
  return true
}

// Auto-initialize on microtask when imported via bare `import 'uitune/client'`,
// while allowing synchronous `import { initUitune } from 'uitune/client'; initUitune({ ... })` to override options!
queueMicrotask(() => {
  if (!explicitConfigured) initUitune()
})

export default initUitune
