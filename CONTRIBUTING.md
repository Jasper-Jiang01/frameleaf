# Contributing to Frameleaf

Thank you for your interest in contributing to Frameleaf!

## Core Principle
Frameleaf's #1 promise is **minimal, trustworthy source writeback** ("only change what you intended to change"). Every PR that touches source editing, patching, or merging must preserve untouched formatting, numeric JSX styles, comments, and pass real `git apply` checks.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173/`.

## Running Checks & Tests

```bash
# Typecheck + production build
npm run build

# Format code
npm run format

# Full Playwright E2E suite (57 tests)
npm test

# On macOS without bundled Chromium headless shell:
CHROME_CHANNEL=chrome npm test
```

## Architecture Overview

- `src/web/styleSource.ts` — CSS / inline style parsing & minimal writeback (PostCSS)
- `src/web/reactComponent.ts` & `src/web/reactPreview.ts` — React 19 JSX/TSX source mapping & sandboxed preview
- `src/web/vueComponent.ts` & `src/web/vuePreview.ts` — Vue 3 SFC source mapping & sandboxed preview
- `src/web/tailwindSource.ts` — Static Tailwind utility class bidirectional editing & zero-network preview synthesis
- `src/web/deliver.ts` — Selective `.patch` generation with coordinate-shift OT & delivery summary
- `src/web/mergeProject.ts` — Line-level three-way merge & conflict resolution
- `src/web/history.ts` — Batched cross-file undo/redo history
- `src/App.tsx` — Application shell, mode switching, and project hub (React 19 + TypeScript)
- `src/features/studio/Studio.tsx` — Visual editing workbench (React 19 + TypeScript)
- `src/features/design/OpenPencilBridge.tsx` — OpenPencil Vue/CanvasKit design canvas bridge
- `scripts/bridge.mjs` — Local filesystem dev bridge CLI (`npm run bridge`)

## Pull Request Guidelines
1. Keep changes focused and add a Playwright regression test in `tests/` for every bug fix or new capability.
2. Never introduce runtime Vite-asset imports (e.g. `.woff2?inline`) into pure modules imported directly by Playwright Node tests (`deliver.ts`, `mergeProject.ts`, `history.ts`).
3. Ensure `npm run build` and `npm test` both pass before requesting review.
