<div align="center">
  <img src="public/leaf.svg" width="48" alt="Frameleaf">
  <h1>Frameleaf</h1>
  <p><strong>Stop burning 5 AI prompts just to nudge 4px of padding.</strong></p>
  <p>Visually fine-tune your live <strong>React, Vue &amp; Tailwind CSS</strong> app — write back clean, minimal code diffs or stream exact visual context to <strong>Cursor &amp; Claude Code</strong>.</p>
  <p>
    <a href="https://jasper-jiang01.github.io/frameleaf/?lang=en&demo=aurora&mode=split"><strong>⚡ Try Live Split Demo</strong></a> ·
    <a href="#quickstart">Quickstart</a> ·
    <a href="#in-page-floating-hud--vite-plugin">Vite Plugin</a> ·
    <a href="#mcp-for-claude-code--cursor">MCP Server</a> ·
    <a href="docs/guide.md">Docs</a> ·
    <a href="README.zh-CN.md">简体中文</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License">
    <img src="https://img.shields.io/badge/runtime_deps-0-7c3aed.svg" alt="Zero runtime dependencies">
    <img src="https://img.shields.io/badge/local--first-no_cloud_%2F_no_API_key-0f172a.svg" alt="Local-first">
  </p>
</div>

---

```sh
npx frameleaf
```

Run one command inside any frontend repository. Frameleaf auto-detects your running `localhost` dev server (`5173`, `3000`, etc.), attaches a **zero-dependency local bridge**, and lets you visually adjust spacing, radius, colors, typography, and copy — writing **surgical 1-line diffs** back to your real source files.

![Alt+Click any element on localhost to tweak Tailwind styles and write a 1-line minimal diff](docs/hud-demo-en.gif)

---

## Why Frameleaf?

AI coding agents (`Claude Code`, `Cursor`, `Codex`, `Antigravity`) are incredible at scaffolding 90% of a UI — and painfully slow at the **last 10% of visual polish**. Prompting an LLM five times to fix optical alignment, card radius, or responsive spacing wastes tokens and risks breaking surrounding logic.

Frameleaf closes that last mile without hijacking your codebase like a low-code builder:

- **🎯 Direct Minimal Diffs (Tailwind, Scoped CSS, JSX)** — Tweak styles visually and write back only the exact changed utility class (including base literals inside `cn()` / `clsx()` / `twMerge()`), `<style scoped>` declaration, or CSS rule. Formatting, comments, and state logic stay untouched.
- **🫧 In-Page Floating HUD (`Alt + Click`)** — Stay right inside your `localhost:5173` tab. Hold `Alt/Option + Click` any element to pop open an isolated Shadow-DOM inspector, step values with `↑`/`↓` (`Shift` for `4px`), and trigger instant native HMR.
- **🤖 Built for Coding Agents (`1-Click Copy` + `--mcp`)** — Hitting a dynamic class expression or a shared template with 6 instances? Frameleaf blocks unsafe writes and hands your AI agent the exact `file:line`, React Fiber / Vue component trail, source snippet, and visual before→after spec.
- **🔬 Full Split Studio When You Need Depth** — Jump into the full browser workbench for live Split CodeMirror editing, `Desktop ⇄ Mobile` quick-flip, per-item `git apply` `.patch` checkboxes, 3-way project sync, and pixel-level design-vs-DOM diffing.

![Frameleaf English Split Studio live-syncing visual edits and per-item minimal diffs](docs/visual-css-en.gif)

![Frameleaf English Split Studio inspecting a Vue component and highlighting exact CSS lines](docs/vue-studio-en.png)

---

## Quickstart

### 1. Zero-Config CLI (Any React / Next.js / Vue / Nuxt / Vite / HTML project)

Start your dev server as usual, then run in your project root:

```sh
npx frameleaf
```

- Opens **Full Visual Studio** pre-connected to your live dev server (or pass `--hud` to launch directly into your live app with the **In-Page Floating HUD**).
- Specify a custom dev port anytime:
  ```sh
  npx frameleaf . --url http://localhost:3000 --hud
  ```

### 2. In-Page Floating HUD & Vite Plugin

Drop 2 lines into `vite.config.ts` (`apply: 'serve'` — runs in dev only, **zero bytes** in production builds):

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import frameleaf from 'frameleaf/vite'

export default defineConfig({
  plugins: [react(), frameleaf()]
})
```

Open your app at `http://localhost:5173`:
1. Hold **`Alt / Option + Click`** on any UI element (or click **Pick** on the bottom-right `Frameleaf` pill).
2. Nudge `Padding`, `Margin`, `Gap`, `Radius`, `Font Size`, `Colors`, or `Text`.
3. Click **Apply Diff** for instant HMR writeback, **Copy for AI** for Cursor / Claude Code, or **Studio ↗** (`/ __frameleaf/`) for full split-view review.

### 3. MCP Server for Claude Code & Cursor

Let your coding agent read whichever UI element you just clicked and tweaked in the browser — zero copy-pasting required:

```json
{
  "mcpServers": {
    "frameleaf": {
      "command": "npx",
      "args": ["frameleaf", "--mcp"]
    }
  }
}
```

Exposes `get_selected_element`, `get_visual_handoff_prompt`, and `inspect_project_ui_stack` over stdio with **zero external runtime dependencies**.

---

## Stack Support

| Stack | Capability | Details |
| :--- | :--- | :--- |
| **React / Vue / HTML + Tailwind CSS** | **In-place utility diffing** | Replaces conflicting static utilities cleanly (including base literals in `cn`, `clsx`, `twMerge`); guards dynamic expressions from corruption |
| **React 19 + CSS / JSX `style={{}}`** | **Two-way visual + code** | React Fiber component & `file:line` resolution, unit-safe inline style patching, minimal stylesheet diffs |
| **Vue 3 + CSS / `<style scoped>`** | **Two-way visual + code** | Component hierarchy trail (`App → Page → Card`), repeated instance stepper, scoped CSS line jump |
| **Next.js / Nuxt / Sass / CSS Modules** | **Live Dev Server Bridge** | 100% native dev-server rendering via loopback proxy + optimistic concurrency disk writeback with HMR |
| **Static HTML + CSS / Design files** | **Standalone Studio** | Zero-setup folder/ZIP import, media-query inspection, `.fig` / `.pen` / `.sketch` import & pixel diff overlay |

![Frameleaf English Visual Workbench inspecting layers and properties](docs/visual-studio-en.png)

---

## Philosophy & Non-Goals

- **100% Local-First** — No cloud accounts, no telemetry, no uploaded source code, no mandatory API keys.
- **Not a Low-Code Site Builder** — Frameleaf never locks you into proprietary runtime wrappers; your repo stays pure React, Vue, Tailwind, and CSS.
- **Safety Over Magic** — Shared selectors and repeated component instances are highlighted before writeback. If an edit cannot be isolated safely, Frameleaf tells you upfront instead of silently breaking sibling pages.

---

## Contributing & Local Development

Requires Node.js 20+ and npm.

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

Run production build and end-to-end Playwright suite:

```sh
npm run build
CHROME_CHANNEL=chrome npm test
```

See the [Editor Guide](docs/guide.md) for keyboard shortcuts, layer navigation, and selective `.patch` workflows.

## License

[MIT](LICENSE) © Jasper Jiang and Frameleaf contributors.
