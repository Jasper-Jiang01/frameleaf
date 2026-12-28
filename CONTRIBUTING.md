# Contributing to uitune

Thank you for your interest in contributing to **uitune**!

## Core Principles

1. **Minimal, deterministic 1-line diffs**: Only touch the exact declaration, Tailwind utility class, or JSX style property the user tuned — preserve surrounding formatting, comments, and dynamic expressions.
2. **Zero runtime npm dependencies**: Everything shipped in `files` (`bin/`, `scripts/`) uses pure Node.js built-ins (`>=20.0.0`) and standard browser APIs so the packed npm tarball stays under **65 KB** (enforced in CI).
3. **Cross-surface parity**: Changes to the runtime probe or bridge must work seamlessly across Web (`localhost`), Desktop Clients (`Tauri` / `Electron`), and Real Mobile (`LAN QR` 60fps remote sync).

## Local Development

```bash
npm ci
npm run build
npm run preview
```

## Running Checks & Tests

```bash
# Build interactive playground & runtime bundle
npm run build

# Format code with Prettier
npm run format

# Full Playwright E2E suite
npm test

# On macOS using system Chrome if Playwright Chromium shell isn't installed:
CHROME_CHANNEL=chrome npm test
```

## Architecture Overview

- `bin/uitune.mjs` — Zero-dep CLI entry (`npx uitune`, `--host`, `--remote`, `--mcp`) with auto dev-server detection and static directory fallback
- `scripts/bridge.mjs` — Local HTTP + raw TCP WebSocket HMR proxy, 60fps multi-device sync hub, exact `file:line` resolver, and surgical source patcher (Tailwind, Vue `<style scoped>`, JSX `style={{}}`, CSS)
- `scripts/overlay-client.js` — Shadow-DOM direct-manipulation inspector, Padding/Margin box-model overlay, Figma-style horizontal drag scrubbers, and mobile bottom-sheet UI
- `scripts/client.mjs` — Dev-only client SDK (`uitune/client`) for Next.js, Webpack, Rspack, Electron & Tauri
- `scripts/vite-plugin.mjs` — Dev-only (`apply: 'serve'`) Vite plugin (`uitune/vite`) with automatic `data-uitune-src="file:line"` JSX/Vue tag stamping
- `scripts/mcp.mjs` — Zero-dependency stdio MCP server exposing picked elements and visual tweaks to Claude Code & Cursor
- `scripts/qr.mjs` — Pure-JS QR code matrix generator (terminal Unicode half-blocks & SVG)
- `site/` & `scripts/build-site.mjs` — Interactive zero-install Live Playground built to `dist/`
- `tests/uitune.spec.ts` — End-to-end Playwright test suite covering Web, Desktop Client, Mobile sync, HMR tunneling, source writeback, and MCP

## Pull Request Guidelines

1. Keep PRs focused and add or update a Playwright regression test in `tests/uitune.spec.ts` for bug fixes and new capabilities.
2. Do not add runtime `dependencies` in `package.json`.
3. Ensure `npm run format`, `npm run build`, and `npm test` pass cleanly before opening a PR.
