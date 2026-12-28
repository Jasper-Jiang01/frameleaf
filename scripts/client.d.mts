export interface UituneClientOptions {
  /** Local uitune dev daemon port (default: `5390`). */
  port?: number
  /** Custom bridge hostname (defaults to current localhost / LAN dev IP). */
  host?: string
  /** Explicit full bridge base URL (e.g. `http://127.0.0.1:5390` or `/__uitune`). */
  bridgeUrl?: string
  /** Optional pre-shared bridge token. */
  token?: string
  /** Start in active element-pick mode immediately on load (default: `false`). */
  startInPick?: boolean
  /** Force UI language (`'zh'` or `'en'`). */
  lang?: 'zh' | 'en'
}

/**
 * Initializes the `uitune` live inspector & real-time source sync probe in development.
 * Automatically no-ops in SSR and `NODE_ENV === 'production'`.
 */
export function initUitune(options?: UituneClientOptions): boolean

export default initUitune
