# Frameleaf editor guide

[Back to the README](../README.md) · [简体中文](guide.zh-CN.md)

## Visual workspace

![Editing a Vue 3 project in the visual workspace](visual-studio.png)

- **Open a project.** The Frameleaf logo opens local folders, files, examples and recent drafts. Imported websites and Vue projects open in **可视化** (Visual). From Design, Visual resumes the current or most recent project.
- **Select a layer.** Click the canvas or layer list. Use the path under the canvas to move up to a parent. Edit styles or plain text in the inspector. Check instance counts before changing a shared template. **当前模板** and **共享样式** in Visual correspond to **模板行内** and **原规则** in Split.
- **Review and deliver.** Cmd/Ctrl + Z undoes across files in editing order. Add Shift to redo. **查看修改** groups retained steps from this session by file. For hand edits or restored drafts, choose **查看源码差异** for the source diff. Choose **导出 ZIP** or press Cmd/Ctrl + S in Visual to export the project.
- **Switch modes.** **定位源码** jumps to Split. Selection and edits stay with the project across Visual, Split and Code. Reloading or switching projects clears undo history. Saved drafts retain the files. Reopening a Vue draft requires trusting it again.

## Vue projects

Open the folder containing `package.json`, `index.html` and `src/` with **导入项目** (Import project). Use **导入文件** (Import files) for a ZIP or a standalone `.vue` file. To explore a working project first, open **分屏** → **Vue 示例** for [Trailnotes](../examples/vue-trails).

1. Search paths in the file tree. Open Vue, JS, TS, CSS and configuration files in tabs. Closing a tab preserves edits. Frameleaf looks for the local module in `index.html`, then common entry points such as `src/main.ts` or `src/main.js`. Without a bootstrap module it mounts `App.vue` or an available component.
2. Review the code. **信任并预览** (Trust and preview) compiles the app and runs it inside a separate sandbox. Only run trusted projects and dependencies. External requests and form submissions are restricted. Preview does not install packages or load environment files. A reload requires a new opt-in.
3. Use the dropdown to switch between the app and an individual component. Isolated components use their defaults and may lack props, routes or app-level registrations. Fix compilation errors in the editor to retry automatically.
4. Pick an element to edit its properties. Split also opens its template. **交互预览** (Interact) lets you press buttons and navigate. Use **返回选取** (Select) to edit the current route. **运行** (Run) starts a separate preview.

### Editing Vue source

| Try this | Expected result |
| --- | --- |
| Set the radius on `.save` | The editor updates the scoped style in [TrailCard.vue](../examples/vue-trails/src/components/TrailCard.vue). The file and line identify the template. The purple link opens the style declaration. |
| Change the Saved page heading size | Split opens [base.css](../examples/vue-trails/src/base.css). Direct changes there also update the preview and inspector. |
| Select a repeated element | The inspector shows how many instances share its template. **模板行内** writes an inline style to that template. Every instance can change. For an individual override, edit the props or data binding. |
| Edit text or state | Plain text is editable. Change interpolations, `v-text`, `v-html` and dynamic styles in the template or script. Stylesheet-only updates retain route and Pinia state. Script, template and inline edits can remount the app. |

### Extra packages

The preview includes Vue 3, Vue Router 4 and Pinia 3. For other browser packages already installed in the target project, run this command **from the Frameleaf repository**. Supply the target folder and the exact package names or subpaths your app imports.

```sh
npm run vue:deps -- /path/to/my-project @lucide/vue
```

Choose **依赖** (Dependencies) in the preview toolbar to load the generated `frameleaf-deps.json`. List multiple packages in one command, separated by spaces. Each load replaces the previous set. Move any previous output before rerunning the command. Bundles are limited to 20 MB, kept in memory for this session and excluded from project exports.

### Compatibility and export

- Supported workflows include Vue 3 single-file components, Options API, script setup, JS, TS, scoped and external CSS, relative imports, `@/` and `~/` aliases to `src/`, literal dynamic imports, images and fonts. Routing uses memory history. Run full type checks in your own toolchain.
- The preview does not run the project's Vite configuration, plugins, SSR or backend. Pages using remote APIs, custom loaders, CSS Modules, Sass/Less, JSX/TSX or server features may require the original build environment. Source editing and export remain available.
- Review changes before downloading `frameleaf-vue.zip`. It preserves imported paths, configuration, lockfiles and assets. Unpack it and use the original project’s install and build instructions. Keep your original backup.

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

When a web draft already exists, switching to Split reopens it. To generate a new page, use **生成代码** to create another draft.

The static workspace imports HTML, HTM, CSS, PNG, JPEG, WebP, GIF, AVIF, SVG, WOFF and WOFF2. Each import is limited to 1,000 files and 40 MB. The size limit covers both the archive and extracted content. Hidden paths including `.env`, node_modules, dist, build, coverage, vendor, common key files and nested archives are skipped. The ZIP only contains files loaded or created in the workspace.

## Compare and review

**对比** (Compare) uses the selected design layer as the reference. From Design mode the other side is freshly generated HTML. From Visual, Code or Split mode it is the current web draft rendered at the design layer's dimensions. **运行** (Run) opens a separate static or Vue preview. Compare uses a snapshot of the current Vue page.

![The original music player and its HTML implementation](compare.png)

Use side-by-side, wipe or highlighted differences. Hover over the difference map to inspect coordinates and colors. Import a cropped PNG, JPEG or WebP screenshot at 1×, 2× or 3× for a comparison with a deployed page. Export the highlighted map as PNG.

![Pink highlights mark pixels above the selected tolerance](diff.png)

Pixels are composited over white and counted when any RGB channel differs by more than the selected tolerance (default 24). Browser rasterization of static HTML via SVG foreignObject, anti-aliasing, compression and font substitution can affect the count. Use a real screenshot for complex content. A comparison is limited to 8 million pixels and 8192 px per side.

## Storage and preview boundaries

- IndexedDB keeps one design and multiple project drafts per origin. Click the logo to resume or remove a draft. Switching modes preserves hand edits. Changes do not automatically flow back into design layers.
- Keep backups before importing another project, clearing browser data or moving to another port. Tabs can overwrite each other's saved drafts. Press Cmd/Ctrl + S in the editor to download the current file.
- The workspace has no project upload backend. The design SDK may request external fonts or icons. Static HTML previews use sandboxed iframes with scripts, form submissions and external resources disabled.
- Preview transformations leave the source intact. Inline scripts and external references may run when exported files are opened outside Frameleaf. Only run files you trust.

## Development

Frameleaf uses Vue 3, TypeScript, Vite, [OpenPencil](https://github.com/open-pencil/open-pencil), [CodeMirror](https://codemirror.net/), parse5 and PostCSS. Start with [the design shell](../src/App.vue), [web workspace](../src/web), [Vue compiler](../src/web/vueComponent.ts), [preview runtime](../src/web/vuePreview.ts), [visual inspector](../src/web/StyleInspector.vue), [CSS source mapping](../src/web/styleSource.ts), [comparison view](../src/Review.vue) or [browser tests](../tests).

```sh
npm run build
npx playwright install chromium
npm test
```

Playwright starts a local production preview on port 5387. On macOS or Linux with Chrome installed, use `CHROME_CHANNEL=chrome npm test` as an alternative. Run `npm run preview` for manual inspection.

## Roadmap

v0.5.0 introduces the standalone visual workspace, recent projects, cross-file undo and a visual change summary. Further v0.5 work will explore deeper layer navigation and React support. Future priorities include precise layout controls, responsive checks, component states and reviewing changes across iterations.

[Issues](https://github.com/Jasper-Jiang01/frameleaf/issues) and pull requests are welcome. Include a minimal reproduction, browser version, viewport dimensions and expected rendering when reporting a visual issue. Remove private content from examples and screenshots.

[MIT License](../LICENSE) © Frameleaf contributors. Third-party libraries and fonts retain their own licenses.
