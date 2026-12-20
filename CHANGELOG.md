# Changelog

All notable changes to Frameleaf are documented in this file.

## [Unreleased]
### Changed
- Polished Studio UI following Figma UI3 & MasterGo visual language (46px header, 28px inspector controls, tabular-nums, 4-tier responsive breakpoints including mobile bottom-sheet inspector).
- Fixed bottom-left example bar overlap (2x2 grid) and right-panel 4-option scope switcher overlap (auto 2x2 grid).
- Added subtle transition animations across mode tabs, sidebar rail tabs, layer/component tabs, code file tabs, and scope switchers (respecting `prefers-reduced-motion`).
- Added open-source repository infrastructure: GitHub Actions CI, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, and issue/PR templates.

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
