<div align="center">
  <img src="public/leaf.svg" width="54" alt="">
  <h1>Frameleaf</h1>
  <p><strong>Select a layer, edit its styles and see the CSS change.</strong></p>
  <p>Local-first · Visual CSS editing · Visual comparison · MIT</p>
  <p><a href="README.md">简体中文</a> · English</p>
</div>

![A selected favorite button with a 24px radius in both the inspector and style.css](docs/studio.png)

**Frameleaf** is an open-source design and front-end workspace that runs in your browser. Generate a web draft from a design, or open an existing static page. A designer can try a different button radius in the inspector. A developer can review the exact CSS change and refine it in the editor. Both work on the same HTML and CSS files, with responsive previews and a visual comparison against the original design.

**v0.3.0** adds two-way editing for 24 CSS properties, plain text editing, source navigation and per-file undo. The interface is in Simplified Chinese. The design document and web draft remain independent. Running full Vue and React projects is on the roadmap.

## Run locally

Use Node.js 24 or 26, npm and a desktop browser with WebGL enabled. No account, model API key or application backend is required.

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

Open the local URL printed by Vite. The first launch loads CanvasKit and other WebAssembly resources. The [Aurora demo](examples/aurora) also works on its own. Open its local `index.html` next to `style.css`.

## Try the split editor

1. Click **分屏** (Split) and then **响应式示例** (Responsive example) at the bottom left. Download any existing web draft before confirming replacement.
2. Select `.like` under **页面图层** (Page layers) or click **Add to favorites** in the preview with the arrow tool on. The editor highlights the opening HTML tag and the inspector opens.
3. Enter `24` in **圆角** (Radius) and press Enter. The editor opens `style.css` and selects the new value in `border-radius: 24px`. Set **填充** (Fill) to `#5036cc` and click outside the field.
4. Replace `24px` with `1rem` in the editor. The button and the inspector update together. Use the undo and redo buttons to step through changes to the active file.
5. Choose **Mobile**. At 720 px or narrower the artwork moves above the track details. Select `h1` and focus **字号** (Font size) to see which media query applies.
6. Use **查看代码变更** (Review changes) to compare with the original files. **下载网页** (Download web files) saves a ZIP containing the source and imported assets. The original files on disk stay intact.

![Mobile preview alongside the responsive CSS and the button inspector](docs/mobile.png)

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

| Starting point | How to use it |
| --- | --- |
| Design | Open a .fig, .pen (pen.dev) or .sketch document. Add SVGs or bitmap images on the canvas. Select a frame, then choose **生成代码** → **HTML** → **在分屏中编辑 HTML / CSS** to generate an editable web draft. |
| Static website | Use **导入文件** to select HTML, CSS and images together. For nested paths, use the folder icon next to **网页文件** in Split mode. Select another HTML tab to change the active page. |
| CSS only | Import a stylesheet to generate a small test page with a `.submit` button. Use **关联到 …** to attach an unlinked stylesheet to the active page. |
| Component export | From the design inspector, generate HTML snippets, React TSX or Vue single-file components. Integrate framework components into your own app. |

The static workspace imports HTML, HTM, CSS, PNG, JPEG, WebP, GIF, AVIF, SVG, WOFF and WOFF2. Each import is limited to 300 supported files and 40 MB. Hidden paths, node_modules and unsupported files are skipped. The ZIP only contains files loaded or created in the workspace.

## Compare and review

**对比** (Compare) uses the selected design layer as the reference. From Design mode the other side is freshly generated HTML. From Code or Split mode it is the current web draft rendered at the design layer's dimensions. **运行** (Run) opens a standalone static preview from the web workspace.

![The original music player and its HTML implementation](docs/compare.png)

Use side-by-side, wipe or highlighted differences. Hover over the difference map to inspect coordinates and colors. Import a cropped PNG, JPEG or WebP screenshot at 1×, 2× or 3× for a comparison with a deployed page. Export the highlighted map as PNG.

Pixels are composited over white and counted when any RGB channel differs by more than the selected tolerance (default 24). Browser rasterization of static HTML via SVG foreignObject, anti-aliasing, compression and font substitution can affect the count. Use a real screenshot for complex content. A comparison is limited to 8 million pixels and 8192 px per side.

## Storage and preview boundaries

- IndexedDB keeps one design and one independent web draft per origin. Return to Split after a reload to resume editing. Switching modes preserves hand edits. Changes do not automatically flow back into design layers.
- Keep backups before importing another project, clearing browser data or moving to another port. Tabs can overwrite each other's saved drafts. Press Cmd/Ctrl + S in the editor to download the current file.
- The workspace has no project upload backend. The design SDK may request external fonts or icons. Web previews use sandboxed iframes with scripts, form submissions and external resources disabled.
- Preview transformations leave the source intact. Inline scripts and external references may run when exported files are opened outside Frameleaf. Only run files you trust.

## Development

Frameleaf uses Vue 3, TypeScript, Vite, [OpenPencil](https://github.com/open-pencil/open-pencil), [CodeMirror](https://codemirror.net/), parse5 and PostCSS. Start with [the design shell](src/App.vue), [web workspace](src/web), [visual inspector](src/web/StyleInspector.vue), [CSS source mapping](src/web/styleSource.ts), [comparison view](src/Review.vue) or [browser tests](tests).

```sh
npm run build
npx playwright install chromium
npm test
```

Playwright starts a local production preview on port 5387. On macOS or Linux with Chrome installed, use `CHROME_CHANNEL=chrome npm test` as an alternative. Run `npm run preview` for manual inspection.

**Roadmap** · Vue and React integration are planned for v0.4 and v0.5, followed by design-to-project mapping and reusable components. GitHub collaboration and CLI integration are longer-term goals.

[Issues](https://github.com/Jasper-Jiang01/frameleaf/issues) and pull requests are welcome. Include a minimal reproduction, browser version, viewport dimensions and expected rendering when reporting a visual issue. Remove private content from examples and screenshots.

[MIT License](LICENSE) © Frameleaf contributors. Third-party libraries and fonts retain their own licenses.
