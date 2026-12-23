# Changelog

All notable changes to Frameleaf are documented in this file.

## [Unreleased]
### Changed
- Polished Studio UI following Figma UI3 & MasterGo visual language (46px header, 28px inspector controls, tabular-nums, 4-tier responsive breakpoints including mobile bottom-sheet inspector).
- Fixed bottom-left example bar overlap (2x2 grid) and right-panel 4-option scope switcher overlap (auto 2x2 grid).
- Added subtle transition animations across mode tabs, sidebar rail tabs, layer/component tabs, code file tabs, and scope switchers (respecting `prefers-reduced-motion`).
- Added open-source repository infrastructure: GitHub Actions CI, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, and issue/PR templates.

## [1.0.3] - 2026-12-23
### Added
- **Figma UI3 visual system**: Redesigned Studio header, segmented mode bar, ghost actions, stealth inspector inputs, crisp `#0D99FF` selection chrome, and instant `?demo=aurora` Live Demo onboarding.
- **Figma-like canvas interactions**: Direct canvas drag-to-move with atomic `position: relative` + `left`/`top` minimal-diff writeback and single-step undo, double-click inline text editing, `⌘/Ctrl + Wheel` & pinch zoom, `Space + drag` canvas panning, and inspect-mode cursor/selection guard.
- **Bilingual UI & CLI**: Instant EN / 简体中文 switcher (`?lang=en` / `?lang=zh`) and `bin/frameleaf.mjs` local launcher with auto-connect bridge.

### Fixed
- **Disk writeback safety (BUG-01, BUG-10)**: Exclusive creation checks block overwriting existing files, empty files, or directories on both File System Access API and local Bridge (`open(..., 'wx')`); partial multi-file write failures roll back committed files in reverse order without advancing baselines.
- **Bridge CSS targeting (BUG-02)**: Replaced regex matching with a pure PostCSS direct-selector matcher (`src/web/bridgeCss.ts`) so editing a parent rule never mutates descendant, pseudo-class, or conditional rules.
- **JSX structural editing (BUG-03, BUG-04)**: Expression-aware brace/string/template scanning prevents false closing-tag truncation (e.g. `{"</div>"}`); duplicating a React component's single root JSX element is blocked cleanly with a clear prompt.
- **Canvas drag & gesture safety (BUG-05, BUG-06)**: Neutralizes dormant `left`/`top` offsets when promoting `static` elements to `relative`; tracks active `pointerId` and cancels cleanly on `pointercancel` or window blur.
- **Inline text editing & undo isolation (BUG-07, BUG-08, BUG-09)**: Blocks single-instance inline text edits cleanly and reverts DOM on failure; prevents `⌘/Ctrl+Z` during inline text editing from undoing prior layout edits; guards `Shift+Enter` on `white-space: normal` nodes and preserves newlines on `pre-wrap`.

## [1.0.2] - 2026-12-20
### Fixed
- **JSX `style={{ ... }}` surgical patching**: Preserves untouched numeric properties (`width: 120`, `aspectRatio: 2`, `gridColumn: 3`), Data URLs with semicolons, and prevents duplicate keys (`TS1117`).
- **Selective `.patch` OT coordinate shifting**: Skipping an earlier edit no longer corrupts offsets of later edits in the same file.
- **Cross-file corner resize**: Batch width + height edits across multiple CSS files into a single undoable step.
- **Three-way merge & full sync**: Properly detects overlapping insert+replace conflicts, removes deleted source files and binary assets, and resets active editor tabs cleanly.
- **Vue interactive preview click stability**: Eliminated Viz compositor hit-test race when toggling between inspect and interactive preview modes.
- **Tailwind CSS**: Expanded full color family replacement (`bg-sky-500`, etc.) and directional padding/margin replacement (`px-4 py-3` → `p-6`).

## [1.0.0] - 2026-12-20
### Added
- React 19 support with zero-network sandboxed preview and JSX/TSX source writeback.
- Tailwind CSS static utility editing and local preview synthesizer.
- Precision canvas resize handles, shared-instance highlights, and single-instance isolation guard.
- Selective `.patch` delivery (`git apply`-compatible) and AI handoff context generator.
- Line-level three-way merge with conflict resolution and local dev bridge CLI (`npm run bridge`).
