# Changelog

All notable changes to `uitune` are documented in this file.

## [1.2.0]

- Choose Instance, Component or Global in the local inspector. Auto keeps the existing writeback behavior.
- Target one mounted instance using a unique selector or edit the exact template shared by its instances. Ambiguous targets stop the edit.
- Confirm a single static CSS variable definition explicitly. Recheck the root value and selected property after HMR. Forward actual stylesheet updates to identical copies in same-origin blank example frames.
- Extend browser and bridge regression tests for isolation, stale targets, confirmation and undo. Minify the packaged bridge with the existing development toolchain.

## [1.1.0]

### Added

- Property badges show direct style declarations, active media conditions and variable references. Unique CSS and component style matches include a source line.
- The inspector estimates shared template instances, selector matches and possible shared rules before inserting a property.
- The browser removes the draft and checks computed styles and text after a save. An unconfirmed edit can be checked again without rewriting the file.

### Changed

- Prefer the active CSS rule when multiple selectors have the same value. Recompute traces after viewport changes.
- Pause queued automatic edits when switching to manual mode. Avoid duplicate commits when an input loses focus.
- Minify the browser client at pack time using the existing Vite development dependency.

## [1.0.0] - 2026-12-28

### Added

- **Dev-Only Code Integration (`0 bytes` in production, `< 65 KB` packed tarball, `0` runtime npm deps)**:
  - `uitune/vite` (`apply: 'serve'`): Same-origin Vite dev middleware & WebSocket upgrade forwarding with VLQ source-map `data-uitune-src="file:line"` tag stamping.
  - `uitune/client`: Universal dev-only client probe for Next.js, Webpack, Rspack, Tauri, and Electron (auto no-ops in SSR and `NODE_ENV === 'production'`), paired with `uitune dev` and `uitune init [--write]`.
- **Direct-Manipulation Floating Inspector & Box-Model Overlay**:
  - Pick any element (`Pick` button or `Alt + Click`) to visualize live **Padding** and **Margin** guides, drag-scrub (`↔`) `Padding`, `Radius`, `Margin`, `Gap`, `Font Size`, and `Weight` at 60fps, or edit colors and text inline.
  - Adapts automatically across desktop Web, frameless **Tauri / Electron** client windows, and real **iPhone / Android** screens over LAN Wi-Fi (`--host` terminal QR code + responsive mobile bottom-sheet).
- **Real-Time 1-Line Source Sync & Reversible Live Undo (`↺`)**:
  - Automatically writes minimal 1-line diffs back to Tailwind CSS v3/v4 utilities (including base strings inside `cn()`, `clsx()`, `twMerge()`), Vue `<style scoped>`, JSX `style={{}}`, and `.css` rules on scrub release, firing native HMR immediately.
  - One-click `↺` revert restores both live DOM and disk source via HMR, with optional `Live Sync` / `Manual` toggle.
- **Built-in Zero-Dep MCP Server (`npx uitune --mcp`)**:
  - Exposes `get_selected_element`, `get_visual_handoff_prompt`, and `inspect_project_ui_stack` over stdio for Claude Code, Cursor, and Antigravity.
- **Interactive Live Playground**: Zero-install browser demo showcasing the 3-step dev workflow and real-time 1-line Tailwind diff syncing.
