<div align="center">
  <img src="public/leaf.svg" width="54" alt="">
  <h1>Frameleaf</h1>
  <p><strong>Find an element, edit its source, and compare the result with the design.</strong></p>
  <p>Local-first · Live HTML and CSS · Visual comparison · MIT</p>
  <p><a href="README.md">简体中文</a> · English</p>
</div>

![Selecting the favorite button highlights its HTML, the corresponding layer and its computed styles.](docs/studio.png)

Frameleaf is a browser-based workspace for designers and front-end developers. Start with a design file or bring an existing static page, including one written by an AI coding assistant. Select a rendered element to find its opening HTML tag, edit the source, then inspect the result at different viewport sizes. You can download the files and continue in your usual editor.

**v0.2.1** includes a design canvas, a multi-file HTML/CSS editor, a responsive preview and pixel comparison. The web inspector currently displays computed styles in read-only mode. Visual CSS editing and running full Vue or React projects are planned. The interface is currently in Simplified Chinese.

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
2. Click **Add to favorites** in the preview. The layer tree selects `.like`, the editor highlights the opening button tag, and the right panel shows its dimensions and styles.
3. In `style.css`, change the `.like` rule from `border-radius: 14px` to `24px`. The preview updates as you type.
4. Choose **Mobile**. At 720 px or narrower the artwork moves above the track details. Drag the divider to resize the panes, double-click it to reset, or switch to a side-by-side layout on desktop.
5. Use **查看代码变更** (Review changes) to compare with the original files. **下载网页** (Download web files) saves a ZIP containing the source and imported assets.

![A mobile viewport beside the HTML source](docs/mobile.png)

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

Frameleaf uses Vue 3, TypeScript, Vite, [OpenPencil](https://github.com/open-pencil/open-pencil), [CodeMirror](https://codemirror.net/) and parse5. Start with [the design shell](src/App.vue), [web workspace](src/web), [comparison view](src/Review.vue) or [browser tests](tests).

```sh
npm run build
npx playwright install chromium
npm test
```

Playwright starts a local production preview on port 5387. On macOS or Linux with Chrome installed, use `CHROME_CHANNEL=chrome npm test` as an alternative. Run `npm run preview` for manual inspection.

**Roadmap** · Visual CSS edits and undo are next, followed by Vue and React integration, design-to-project mapping and reusable components. GitHub collaboration and CLI integration are longer-term goals.

[Issues](https://github.com/Jasper-Jiang01/frameleaf/issues) and pull requests are welcome. Include a minimal reproduction, browser version, viewport dimensions and expected rendering when reporting a visual issue. Remove private content from examples and screenshots.

[MIT License](LICENSE) © Frameleaf contributors. Third-party libraries and fonts retain their own licenses.
