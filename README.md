<div align="center">
  <img src="public/uitune.svg" width="52" alt="uitune">
  <h1>uitune</h1>
  <p><strong>Integrate once in dev code — dynamically tune UI in your dev environment and sync minimal 1-line diffs in real time.</strong></p>
  <p>Stop burning 5 AI prompts just to fix 4px of optical padding. Wire <code>uitune</code> into your dev setup (<strong>0 bytes</strong> in production), scrub styles at 60fps across <strong>Web</strong>, <strong>Tauri / Electron</strong>, and <strong>real iPhone / Android</strong>, and watch real source files + HMR sync automatically.</p>
  <p>
    <a href="https://jasper-jiang01.github.io/uitune/"><strong>⚡ Try Live Interactive Demo</strong></a> ·
    <a href="#how-it-works-3-step-dev-workflow">3-Step Workflow</a> ·
    <a href="#step-1--integrate-in-code-dev-only">Code Integration</a> ·
    <a href="#multi-device-real-time-sync-mobile--desktop-clients">Mobile &amp; Tauri/Electron</a> ·
    <a href="#mcp-for-claude-code--cursor">MCP Server</a> ·
    <a href="README.zh-CN.md">简体中文</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License">
    <img src="https://img.shields.io/badge/runtime_deps-0-7c3aed.svg" alt="Zero runtime dependencies">
    <img src="https://img.shields.io/badge/prod_bundle-0_bytes-0284c7.svg" alt="0 bytes in production">
    <img src="https://img.shields.io/badge/package_size-%3C_65_KB-0f172a.svg" alt="Under 65 KB">
  </p>
</div>

---

```sh
npm i -D uitune
```

```ts
// vite.config.ts — dev-only (`apply: 'serve'`), 0 bytes in production builds
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [react(), uitune()]
})
```

Zero runtime dependencies. **0 bytes** in production builds. 100% local real-time HMR sync.

![Alt+Click any element in dev mode to inspect box-model bands, scrub styles, and sync 1-line Tailwind diffs in real time](docs/uitune-hero.gif)

---

## How It Works (3-Step Dev Workflow)

1. **Integrate in Code (Dev-Only)** — Add `uitune/vite` to `vite.config.ts` (or `import 'uitune/client'` in Next.js / Webpack / Tauri / Electron dev entries). `uitune` stamps exact `file:line` anchors at compile time and strips down to **0 bytes** in production builds.
2. **Dynamically Tune in Your Dev Environment** — Run `npm run dev` as usual on your real dev port (`localhost:5173`, `localhost:3000`, `tauri dev`, or LAN mobile URL). Pick any element to reveal live **Padding / Margin** guides and drag-scrub (`↔`) `Padding`, `Radius`, `Gap`, `Font Size`, `Color`, or `Text` at **60fps**.
3. **Real-Time Source & Multi-Device Sync** — No manual "Save / Apply" button needed. Releasing a scrub or clicking a preset **automatically writes a surgical 1-line diff** back to your source file (`Tailwind`, `cn()`, `Vue <style scoped>`, `JSX style={{}}`, or `.css`) and triggers native HMR across all connected screens in real time.

---

## Quickstart

### Step 1 — Integrate in Code (Dev-Only)

Install as a dev dependency:

```sh
npm i -D uitune
```

#### Option A: Vite, Tauri + Vite & Electron-Vite (`React` / `Vue` / `Svelte` / `Astro`)

Add `uitune()` to `vite.config.ts` (or run `npx uitune init --write` to wire it automatically):

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [react(), uitune()]
})
```

> `uitune/vite` mounts `/__uitune*` and `/__uitune_ws` **same-origin** directly onto Vite's own dev server — no extra proxy port needed, and `vite --host` works out of the box on real phones over Wi-Fi!

In a monorepo, use `uitune({ sourceRoot: '..' })` when the Vite app and shared components are siblings. This expands the bridge's editable directory to the parent. Use the smallest trusted root. By default only the app is editable.

SvelteKit examples in same-origin frames can be selected with Alt/Option + click. Editing a shared component affects all its instances. Runtime bindings such as `v-bind()` and Svelte interpolations are protected when editing adjacent literal values.

#### Option B: Next.js, Webpack, Rspack, or Custom Electron / Tauri (`uitune/client`)

1. Import `uitune/client` in your app's root layout or client entry (auto no-ops in SSR and `NODE_ENV === 'production'`):

```ts
if (process.env.NODE_ENV === 'development') {
  import('uitune/client')
}
```

2. Run your dev command alongside the `uitune` real-time sync daemon in `package.json`:

```json
{
  "scripts": {
    "dev": "uitune dev -- next dev"
  }
}
```

*(For raw HTML / custom WebViews without a bundler, include `<script src="http://127.0.0.1:5390/__uitune.js"></script>` in development and run `npx uitune dev`.)*

---

### Step 2 — Dynamically Modify in Dev & Sync in Real Time

Start your dev server (`npm run dev` or `tauri dev`) and open your app:

- **Pick & Scrub**: Click **Pick** in the floating `uitune` pill (or hold `Alt + Click` on any element). Drag horizontally (`↔`) on `Padding`, `Radius`, `Margin`, `Gap`, `Font Size`, or `Weight` labels.
- **Instant Source Sync**: Every adjustment previews at 60fps and **auto-syncs minimal 1-line diffs** straight to your real source file on release, firing native Vite / Next / Vue HMR automatically.
- **Reversible Live Undo (`↺`)**: Revert an element back to its initial baseline on disk via HMR in one click, or click the **`Live Sync`** badge if you ever want to pause into manual batch mode.

---

### Multi-Device Real-Time Sync (Mobile & Desktop Clients)

- **Real iPhone / Android over Wi-Fi**: Run `vite --host` (or `uitune dev --host -- next dev -H 0.0.0.0`) and scan the terminal LAN QR code (or open your LAN URL) on your phone. Tap **Pick** on your phone to tune elements directly via the responsive touch bottom-sheet and watch your source code + HMR sync in real time!
- **Frameless Tauri / Electron Apps**: Tune padding, typography, and colors directly inside your desktop client window via the floating HUD without opening bulky DevTools.

---

### MCP for Claude Code & Cursor

Stream the exact element, `file:line`, device viewport, and live visual tweaks you just tuned in your dev environment straight to your coding agent:

```json
{
  "mcpServers": {
    "uitune": {
      "command": "npx",
      "args": ["uitune", "--mcp"]
    }
  }
}
```

Exposes `get_selected_element`, `get_visual_handoff_prompt`, and `inspect_project_ui_stack` over stdio with **zero external dependencies**.

---

## Stack Support

| Target / Stack | Code Integration | Real-Time Source Sync |
| :--- | :--- | :--- |
| **Vite (React / Vue / Svelte / Astro)** | `import uitune from 'uitune/vite'` | Same-origin middleware + source-map `file:line` stamping + instant HMR |
| **Next.js / Webpack / Rspack** | `import('uitune/client')` + `uitune dev` | React 19 `_debugStack` / React 18 `_debugSource` / Vue SFC + live file writeback |
| **Tailwind CSS (v3 & v4)** | Works automatically | In-place utility replacement (including base strings inside `cn` / `clsx` / `twMerge`) |
| **Vue 3 / Nuxt & Scoped CSS** | `uitune/vite` or `uitune/client` | Updates `<style scoped>` declarations, `.css` rules, or Tailwind utilities |
| **Tauri / Electron / Capacitor** | `uitune/vite` or `uitune/client` | Direct in-window HUD + live disk writeback & HMR |

---

## Local Development & Tests

```sh
git clone https://github.com/Jasper-Jiang01/uitune.git
cd uitune
npm ci
npm run build
CHROME_CHANNEL=chrome npm test
```

## License

[MIT](LICENSE) © Jasper Jiang and uitune contributors.
