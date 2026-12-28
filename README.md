<div align="center">
  <img src="public/uitune.svg" width="52" alt="uitune">
  <h1>uitune</h1>
  <p><strong>Point, scrub &amp; live-tune UI across Web, Desktop Clients &amp; Mobile — write back minimal 1-line diffs.</strong></p>
  <p>Stop burning 5 AI prompts just to fix 4px of optical padding. Click any element inside your running <strong>localhost</strong> page, <strong>Electron / Tauri</strong> app, or <strong>real iPhone / Android</strong> screen to scrub styles at 60fps and patch your real source files.</p>
  <p>
    <a href="https://jasper-jiang01.github.io/uitune/"><strong>⚡ Try Live Interactive Demo</strong></a> ·
    <a href="#quickstart">Quickstart</a> ·
    <a href="#3-desktop-clients-tauri--electron-or-custom-webviews">Tauri &amp; Electron</a> ·
    <a href="#4-mobile-real-device-60fps-remote-sync">Mobile QR Sync</a> ·
    <a href="#5-mcp-server-for-claude-code--cursor">MCP Server</a> ·
    <a href="README.zh-CN.md">简体中文</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License">
    <img src="https://img.shields.io/badge/runtime_deps-0-7c3aed.svg" alt="Zero runtime dependencies">
    <img src="https://img.shields.io/badge/package_size-%3C_50_KB-0f172a.svg" alt="Under 50 KB">
  </p>
</div>

---

```sh
npx uitune
```

Zero runtime dependencies. **48 KB** packed. 100% local (no cloud account, no API key).

![Alt+Click any element to inspect box-model padding/margin, scrub styles, and write 1-line Tailwind diffs](docs/uitune-hero.gif)

---

## Why `uitune`?

Coding agents (`Claude Code`, `Cursor`, `Codex`, `Antigravity`) scaffold 90% of frontend UI in seconds — and waste 20 minutes of prompt ping-pong on the **last 10% of optical polish** (spacing, border radius, font weight, mobile safe-area padding, or frameless desktop client tweaks).

`uitune` embeds a surgical **Shadow-DOM direct-manipulation inspector** directly into every screen you build:

- **🎛 Figma-Grade Scrubbing & Box-Model Overlay** — `Alt + Click` (or tap) any element to reveal live **Padding (mint)** and **Margin (amber)** bands. Drag horizontally (`↔`) on `Padding`, `Radius`, `Gap`, or `Font Size` labels to scrub values smoothly, or tap 1-click Tailwind presets.
- **📱 Web + Desktop Clients (`Tauri` / `Electron`) + Real Mobile (`LAN QR`)** — Not limited to desktop Chrome. Drop 1 `<script>` (or `uitune/vite`) into frameless **Tauri / Electron** apps, or run `npx uitune --host` to scan a terminal QR code on your **real iPhone / Android** — tap an element on your phone and scrub its parameters from your Mac at **60fps**!
- **🎯 Deterministic 1-Line Source Diffs** — Patches static Tailwind utilities (including base literals inside `cn()`, `clsx()`, `twMerge()`), Vue `<style scoped>`, JSX `style={{}}`, and CSS rules in place. Resolves exact `file:line` via React 19 `_debugStack`, Vue SFC metadata, or Vite dev source-stamping — with raw TCP WebSocket tunneling so native HMR fires instantly.
- **🤖 Built-in MCP & 1-Click AI Context** — Hitting dynamic conditional classes or shared multi-instance components? Stream the exact `file:line`, device viewport, component name, and scrubbed visual tweaks straight to **Claude Code & Cursor** via `npx uitune --mcp`.

![Multi-Device Remote Console syncing live tweaks across Mobile, Tauri/Electron, and local source files](docs/uitune-remote.png)

---

## Quickstart

### 1. Zero-Config CLI (Any React, Next.js, Vue, Nuxt, Vite, Astro, or HTML repo)

Start your dev server as usual, then run in your project root:

```sh
npx uitune
```

Want to tune on a **real iPhone or Android** over Wi-Fi with a terminal QR code + Mac remote control console?

```sh
npx uitune --host --remote
```

### 2. Vite Plugin (Web, Tauri + Vite & Electron-Vite)

Add 2 lines to `vite.config.ts` (`apply: 'serve'` — dev-only, **0 bytes** in production builds, plus automatic `file:line` tag stamping so even identical sibling buttons patch with 100% precision):

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [react(), uitune()]
})
```

### 3. Desktop Clients (Tauri & Electron) or Custom WebViews

If your desktop client doesn't use Vite, run `npx uitune` in your project directory and add one dev-only `<script>` tag to your client window HTML:

```html
<script src="http://127.0.0.1:5390/__uitune.js"></script>
```

You immediately get in-window `Alt + Click` inspection, box-model guides, remote panel sync (`http://127.0.0.1:5390/__uitune/panel`), and direct disk writeback — no bulky DevTools pane crushing your frameless window.

### 4. Mobile Real-Device 60fps Remote Sync

Debugging mobile Safari or hybrid WebViews (`Capacitor`, `Ionic`, H5) on a narrow 390px screen?
1. Run `npx uitune --host --remote`.
2. Scan the terminal QR code with your phone camera.
3. Tap **Arm Pick on Devices** on your Mac Remote Console, tap any button on your phone, and drag-scrub `Padding` / `Radius` / `Font Size` on your Mac while watching your real phone morph at **60fps** — then click **Apply Minimal Diff to Disk**.

### 5. MCP Server for Claude Code & Cursor

Let your coding agent read whichever element you just picked and scrubbed on Web, Tauri/Electron, or Mobile:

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

| Target / Stack | Support | How It Works |
| :--- | :--- | :--- |
| **Tailwind CSS (v3 & v4)** | **In-place utility diffing** | Replaces conflicting spacing, radius, font, size & color utilities (including base strings in `cn` / `clsx` / `twMerge`) |
| **React 19 & React 18** | **Exact `file:line` + JSX** | Parses React 19 `_debugStack`, React 18 `_debugSource`, and `uitune/vite` tags; patches Tailwind, CSS, or `style={{}}` |
| **Vue 3 / Nuxt** | **SFC & `<style scoped>`** | Resolves Vue component files and updates `<style scoped>` declarations or Tailwind classes cleanly |
| **Tauri / Electron / Capacitor** | **In-Window + Remote UI** | Works inside `WKWebView` / `WebView2` / Chromium via `uitune/vite` or 1-line `<script>` |
| **Static HTML + CSS** | **Built-in server** | Run `npx uitune` in any HTML folder — spins up an automatic static server + live CSS rule patcher |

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
