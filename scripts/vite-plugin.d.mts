export interface UituneViteOptions {
  /** Explicit editable workspace root relative to Vite root. Defaults to the Vite app only. */
  sourceRoot?: string
  /** Fixed local port for the internal uitune sync daemon (defaults to ephemeral `0`). */
  port?: number
  /** Expose LAN IP & mobile QR pairing endpoint (auto-enabled when Vite `server.host` is truthy). */
  host?: boolean
  /** Custom authentication token for the local dev session. */
  token?: string
  /** Stamp intrinsic JSX/Vue tags with `data-uitune-src="file:line:col"` in dev mode (default: `true`). */
  stampSource?: boolean
  /** Start in active left-click pick mode immediately when the dev page opens (default: `false`). */
  startInPick?: boolean
  /** Automatically write minimal 1-line diffs & trigger HMR in real time as styles are tuned (default: `true`). */
  autoSync?: boolean
  /** Suppress terminal startup banner log in Vite dev output. */
  silent?: boolean
}

export function uitune(options?: UituneViteOptions): {
  name: string
  apply?: 'serve' | 'build'
  enforce?: 'pre' | 'post'
  configResolved?: (config: any) => void
  transform?: (
    code: string,
    id: string,
    context?: { ssr?: boolean }
  ) => { code: string; map: null } | null
  configureServer?: (server: any) => void
  transformIndexHtml?: (html: string) => Promise<any> | any
}

export default uitune
