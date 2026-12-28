# Changelog

All notable changes to `uitune` are documented in this file.

## [1.0.0] - 2026-12-28

### Added

- **48 KB Zero-Dependency Package (`npx uitune`)**: Pure Node.js (`>=20.0.0`) CLI, HTTP + raw TCP WebSocket HMR bridge, Vite plugin, QR pairing engine, and stdio MCP server with `0` runtime npm dependencies.
- **Shadow-DOM Direct-Manipulation Inspector**: `Alt + Click` (or tap) any element to inspect live **Padding (mint)** and **Margin (amber)** box-model bands, scrub `Padding`, `Radius`, `Gap`, and `Font Size` horizontally (`↔`) at 60fps, or apply 1-click Tailwind presets.
- **Web + Desktop Clients (`Tauri` / `Electron`) + Real Mobile (`LAN QR`)**:
  - Works on any local Web dev server (`React`, `Next.js`, `Vue`, `Nuxt`, `Vite`, `Astro`, or static HTML).
  - 1-line `<script src="http://127.0.0.1:5390/__uitune.js">` or `uitune/vite` integration for frameless **Tauri** and **Electron** windows without opening bulky DevTools.
  - `npx uitune --host --remote` terminal QR pairing + Mac Remote Console for picking elements on a real iPhone/Android and scrubbing parameters across screens at 60fps over WebSocket.
- **Deterministic 1-Line Source Diffs**:
  - Exact `file:line` resolution via `uitune/vite` dev source-stamping, React 19 `_debugStack`, React 18 `_debugSource`, and Vue SFC `__file`.
  - In-place patching for Tailwind CSS v3/v4 utilities (including base literals inside `cn()`, `clsx()`, `twMerge()`), Vue `<style scoped>`, JSX `style={{}}`, and standard CSS rules.
- **Built-in MCP Server (`npx uitune --mcp`)**: Streams selected element context, `file:line`, device viewport, and scrubbed visual tweaks directly to Claude Code and Cursor over stdio (`get_selected_element`, `get_visual_handoff_prompt`, `inspect_project_ui_stack`).
- **Interactive Zero-Install Playground**: Static browser demo showcasing live Web, Desktop Client, and Mobile inspection & 1-line Tailwind diff previews.
