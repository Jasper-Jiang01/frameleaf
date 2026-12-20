<div align="center">
  <img src="public/leaf.svg" width="48" alt="">
  <h1>Frameleaf</h1>
  <p><strong>Edit a working page visually. Hand off the source files.</strong></p>
  <p>English · <a href="README.zh-CN.md">简体中文</a></p>
  <p><a href="#run-locally">Run locally</a> · <a href="#edit-a-vue-project">Vue projects</a> · <a href="#try-it-on-a-button">Try the example</a> · <a href="docs/guide.md">Editor guide</a> · <a href="LICENSE">MIT license</a></p>
</div>

Frameleaf is an open-source visual workspace for existing Vue 3 and HTML/CSS projects. Open a local folder, select an element on the running page and adjust its text, spacing, color or layout. Export the edited source and assets as a ZIP. It runs in your browser without an account or API key.

![The visual workspace with page layers, a selected Save trail button and the radius set to 24px](docs/visual-studio.png)

## Find the right layer in v0.5.1

| When you need to… | Try this |
| --- | --- |
| Find one item in a long page | Search the tree by text, tag, CSS class or ID. Matching layers retain their ancestors. Press Enter to select the first match. |
| Select a button behind an icon | Alt/Option-click to move up one level, or right-click and choose a layer under the pointer. Hover to preview bounds. The purple selection shows the actual size. |
| Trace a Vue component | Open **组件** (Components) or follow `App → Explore → TrailCard` in the inspector. Double-click a component row to focus its layers. |
| Check repeated instances | Step between instances with the arrows in the inspector. Focus filters the tree. Editing a shared template can still affect every instance. |

[Layer navigation, shortcuts and component scope](docs/guide.md#layers-and-components)

## Edit a real button with the code panel closed

Try changing the radius of a button in [Trailnotes](examples/vue-trails).

1. Click the Frameleaf logo and choose **Trails · Vue 3**. If you trust the sample, choose **信任并预览** (Trust and preview). For your own folder, use **导入项目** (Import project).
2. Click **Save trail** on the canvas. Set **圆角** (Radius) from `12px` to `24` and press Enter. If you pick a nested icon, use the path below the canvas to select its parent.
3. Undo and redo the edit, switch to **Mobile** to check the layout, then use **交互预览** (Interact) to test the button.
4. Choose **查看修改** (Review edits) to check the radius change and target file. Choose **导出 ZIP** (Export ZIP) to download a copy. The original folder stays untouched.

Developers can switch to **分屏** (Split) to inspect [TrailCard.vue](examples/vue-trails/src/components/TrailCard.vue) or edit the source directly. Visual, Split and Code share one project and undo history. **设计** (Design) keeps a separate design document.

## Run locally

Use Node.js 24 or 26, npm and a desktop browser with WebGL enabled. We recommend Chrome. The interface is currently in Simplified Chinese.

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

Open the local URL printed by Vite. The first launch loads CanvasKit and opens a music player design.

## Edit a Vue project

Open a project folder with **导入项目** (Import project), or pick a ZIP or a single `.vue` file with **导入文件** (Import files). You can inspect the source before running any code.

![Frameleaf selects the Save trail button and updates its scoped radius in TrailCard.vue](docs/vue-studio.png)

1. Open **分屏** (Split) → **Vue 示例** (Vue example) → **信任并预览** (Trust and preview).
2. Pick **Save trail** on the canvas. Follow the selection through [Explore.vue](examples/vue-trails/src/pages/Explore.vue) to the button in [TrailCard.vue](examples/vue-trails/src/components/TrailCard.vue). Set **圆角** (Radius) to `24` and press Enter. The editor highlights `border-radius: 24px` in the component’s scoped style block.
3. Change the value to `1rem` in the editor. Check the preview and the inspector, then use **交互预览** (Interact) to save the trail and visit **Saved**. **返回选取** (Select) resumes visual editing on that route.
4. Review the diff, then use **下载工程** (Download project) to export the edited source tree. The original folder stays untouched.

[Vue project guide and dependency support](docs/guide.md#vue-projects) · [Runnable example](examples/vue-trails)

## Try it on a button

![Editing the Aurora button in Frameleaf. The inspector sets the radius to 24px and changes the fill to teal. Editing style.css turns the button purple again.](docs/visual-css.gif)

*The [Aurora example](examples/aurora) in Split view. [View a still screenshot](docs/studio.png).*

1. Open **分屏** (Split) and click **响应式示例** (Responsive example) at the bottom left.
2. Select `.like` under **页面图层** (Page layers). In **圆角** (Radius), type `24` and press Enter. The editor jumps to the declaration in [style.css](examples/aurora/style.css).

   ```diff
   -  border-radius: 14px;
   +  border-radius: 24px;
   ```

3. Set **填充** (Fill) to `#087e72` and press Enter. In the CSS editor, change it back to `#6849e8`. Watch the button and the inspector turn purple together.
4. Click **查看代码变更** (Review changes) to check the edit. **下载网页** (Download website) exports a ZIP. The original files on disk stay untouched.

**What if two buttons share a class?** By default, Frameleaf uses an inline override when a selector matches multiple elements on the page. Choose **共享样式** in Visual or **原规则** in Split to edit the shared rule. [See how Frameleaf chooses where to write](docs/guide.md#where-visual-edits-go).

## Bring your own work

| Start with | What you can do |
| --- | --- |
| Vue 3 | Search the project tree, edit templates, scripts and styles, or preview a single component. Vue Router and Pinia are included. |
| HTML and CSS | Import files together or open a static site folder. Edit text and 24 CSS properties, inspect the active media query and undo across files in editing order. |
| A design file | Open a `.fig`, `.pen` (pen.dev) or `.sketch` file. Select a frame to generate editable HTML and CSS, or export a React or Vue component. |
| A screenshot | Compare a design layer with a screenshot or the rendered HTML. Drag the divider to check alignment or export a PNG of the highlighted differences. |

[Compare a design and its implementation](docs/guide.md#compare-and-review) · [Supported files and limits](docs/guide.md#bring-your-own-files)

## What v0.5.1 supports

- **Two-way editing** connects the selected layer to its Vue template, scoped styles, external CSS or static HTML. Shared templates affect every instance. Change runtime bindings in code. The design draft remains independent.
- **Vue preview** runs trusted client-side code in a sandbox after you opt in. It supports common Vue 3 and Vite layouts. Extra packages may need [local bundling](docs/guide.md#extra-packages). Server rendering, arbitrary Vite plugins and React projects are outside this preview.
- **Local drafts** live in browser storage, with one design and multiple projects per origin. Click the Frameleaf logo to resume or remove a draft. Undo history lasts for the current editing session. Download backups before clearing site data or switching ports.
- **Static previews** disable scripts, form submissions and external resources. The design SDK may fetch fonts or icons. Exported pages can run their original scripts outside the preview. [Storage and preview details](docs/guide.md#storage-and-preview-boundaries)

## Development

Built with Vue, TypeScript, [OpenPencil](https://github.com/open-pencil/open-pencil) and [CodeMirror](https://codemirror.net/). See the [build and test instructions](docs/guide.md#development) and [roadmap](docs/guide.md#roadmap).

If an edit affects the wrong element, [report it](https://github.com/Jasper-Jiang01/frameleaf/issues) with a small Vue or HTML/CSS example, your browser version, viewport width and the result you expected. Remove private data first.

[MIT License](LICENSE) © Frameleaf contributors
