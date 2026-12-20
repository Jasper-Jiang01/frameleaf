# Frameleaf editor guide

[Back to the README](../README.md) · [简体中文](guide.zh-CN.md)

## Inspect a responsive rule

Open **分屏** (Split) and load **响应式示例** (Responsive example). Switch to **Mobile**. At 720 px or narrower, the artwork moves above the track details. Select `h1` and focus **字号** (Font size) to see the active media query. Switch back to **Desktop** to see the heading change from `28px` to `36px`.

![Mobile preview alongside the responsive CSS and the button inspector](mobile.png)

## Where visual edits go

Focus a field to see the source file, selector and write target. Click the source link to jump to the declaration, or the tag name to return to the HTML. Hover over a field to see the computed value.

| Scope | Behavior |
| --- | --- |
| 自动 (Auto) | Update an individual rule when possible. For shared selectors and external stylesheets in multi-page projects, write an inline override on the selected element. |
| 仅此元素 (This element) | Add or update the HTML `style` attribute on this element. |
| 原规则 (Original rule) | Edit the active rule, potentially changing every matching element. An existing inline declaration or missing rule leads to an inline edit. |

For example, to change both buttons that share a `.btn` rule, select **原规则** before entering `8 16` in **内边距** (Padding). Auto keeps the change local. Remove an inline override in the source to follow the shared rule again.

- Edit dimensions, colors, opacity, spacing, positioning, Flex and Grid layouts, typography, borders and shadows. Controls adapt to the layout. Plain text elements also have an editable text field.
- Type to preview a CSS value. Press Enter or blur to commit, Esc to cancel, or ↑ and ↓ to adjust a single number. Bare lengths default to px. Invalid input leaves the source unchanged.
- Frameleaf tracks local stylesheets, embedded style blocks and inline declarations. Check the active media query before changing a responsive style. Use the editor for complex nesting, pseudo-elements, animations and variable definitions. Replacing a `var(...)` reference edits that declaration only.

## Bring your own files

![Design layers, the canvas and the inspector](editor.png)

| Starting point | How to use it |
| --- | --- |
| Design | Open a .fig, .pen (pen.dev) or .sketch document. Add SVGs or bitmap images on the canvas. Select a frame, then choose **生成代码** → **HTML** → **在分屏中编辑 HTML / CSS** to generate an editable web draft. |
| Static website | Use **导入文件** to select HTML, CSS and images together. For nested paths, use the folder icon next to **网页文件** in Split mode. Select another HTML tab to change the active page. |
| CSS only | Import a stylesheet to generate a small test page with a `.submit` button. Use **关联到 …** to attach an unlinked stylesheet to the active page. |
| Component export | From the design inspector, generate HTML snippets, React TSX or Vue single-file components. Integrate framework components into your own app. |

When a web draft already exists, switching to Split reopens it. To generate a new page, use **生成代码** and confirm replacement after downloading any changes you want to keep.

The static workspace imports HTML, HTM, CSS, PNG, JPEG, WebP, GIF, AVIF, SVG, WOFF and WOFF2. Each import is limited to 300 supported files and 40 MB. Hidden paths, node_modules and unsupported files are skipped. The ZIP only contains files loaded or created in the workspace.

## Compare and review

**对比** (Compare) uses the selected design layer as the reference. From Design mode the other side is freshly generated HTML. From Code or Split mode it is the current web draft rendered at the design layer's dimensions. **运行** (Run) opens a standalone static preview from the web workspace.

![The original music player and its HTML implementation](compare.png)

Use side-by-side, wipe or highlighted differences. Hover over the difference map to inspect coordinates and colors. Import a cropped PNG, JPEG or WebP screenshot at 1×, 2× or 3× for a comparison with a deployed page. Export the highlighted map as PNG.

![Pink highlights mark pixels above the selected tolerance](diff.png)

Pixels are composited over white and counted when any RGB channel differs by more than the selected tolerance (default 24). Browser rasterization of static HTML via SVG foreignObject, anti-aliasing, compression and font substitution can affect the count. Use a real screenshot for complex content. A comparison is limited to 8 million pixels and 8192 px per side.

## Storage and preview boundaries

- IndexedDB keeps one design and one independent web draft per origin. Return to Split after a reload to resume editing. Switching modes preserves hand edits. Changes do not automatically flow back into design layers.
- Keep backups before importing another project, clearing browser data or moving to another port. Tabs can overwrite each other's saved drafts. Press Cmd/Ctrl + S in the editor to download the current file.
- The workspace has no project upload backend. The design SDK may request external fonts or icons. Web previews use sandboxed iframes with scripts, form submissions and external resources disabled.
- Preview transformations leave the source intact. Inline scripts and external references may run when exported files are opened outside Frameleaf. Only run files you trust.

## Development

Frameleaf uses Vue 3, TypeScript, Vite, [OpenPencil](https://github.com/open-pencil/open-pencil), [CodeMirror](https://codemirror.net/), parse5 and PostCSS. Start with [the design shell](../src/App.vue), [web workspace](../src/web), [visual inspector](../src/web/StyleInspector.vue), [CSS source mapping](../src/web/styleSource.ts), [comparison view](../src/Review.vue) or [browser tests](../tests).

```sh
npm run build
npx playwright install chromium
npm test
```

Playwright starts a local production preview on port 5387. On macOS or Linux with Chrome installed, use `CHROME_CHANNEL=chrome npm test` as an alternative. Run `npm run preview` for manual inspection.

## Roadmap

Vue and React project support is planned for v0.4 and v0.5. Later work may cover mapping design layers to existing components, GitHub collaboration and a CLI.

[Issues](https://github.com/Jasper-Jiang01/frameleaf/issues) and pull requests are welcome. Include a minimal reproduction, browser version, viewport dimensions and expected rendering when reporting a visual issue. Remove private content from examples and screenshots.

[MIT License](../LICENSE) © Frameleaf contributors. Third-party libraries and fonts retain their own licenses.
