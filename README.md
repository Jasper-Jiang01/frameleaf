<div align="center">
  <img src="public/leaf.svg" width="48" alt="">
  <h1>Frameleaf</h1>
  <p><strong>Edit a page visually. See exactly which CSS changed.</strong></p>
  <p>English · <a href="README.zh-CN.md">简体中文</a></p>
  <p><a href="#run-locally">Run locally</a> · <a href="#try-it-on-a-button">Try the example</a> · <a href="docs/guide.md">Editor guide</a> · <a href="LICENSE">MIT license</a></p>
</div>

Frameleaf is a local HTML and CSS editor that runs in your browser. Pick an element in the preview and change its styles in the inspector. Edit the CSS directly and the preview and inspector update together. No account or API key required.

![Editing the Aurora button in Frameleaf. The inspector sets the radius to 24px and changes the fill to teal. Editing style.css turns the button purple again.](docs/visual-css.gif)

*The [Aurora example](examples/aurora) in Split view. [View a still screenshot](docs/studio.png).*

## Run locally

Use Node.js 24 or 26, npm and a desktop browser with WebGL enabled. We recommend Chrome. The interface is currently in Simplified Chinese.

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

Open the local URL printed by Vite. The first launch loads CanvasKit and opens a music player design.

## Try it on a button

1. Open **分屏** (Split) and click **响应式示例** (Responsive example) at the bottom left. If you have a web draft, download a backup before replacing it.
2. Select `.like` under **页面图层** (Page layers). In **圆角** (Radius), type `24` and press Enter. The editor jumps to the declaration in [style.css](examples/aurora/style.css).

   ```diff
   -  border-radius: 14px;
   +  border-radius: 24px;
   ```

3. Set **填充** (Fill) to `#087e72` and press Enter. In the CSS editor, change it back to `#6849e8`. Watch the button and the inspector turn purple together.
4. Click **查看代码变更** (Review changes) to check the edit. **下载网页** (Download website) exports a ZIP. The original files on disk stay untouched.

**What if two buttons share a class?** By default, Frameleaf uses an inline override when a selector matches multiple elements on the page. Choose **原规则** (Original rule) to edit the shared rule. [See how Frameleaf chooses where to write](docs/guide.md#where-visual-edits-go).

## Bring your own work

| Start with | What you can do |
| --- | --- |
| HTML and CSS | Import files together or open a static site folder. Edit text and 24 CSS properties, inspect the active media query and undo changes per file. |
| A design file | Open a `.fig`, `.pen` (pen.dev) or `.sketch` file. Select a frame to generate editable HTML and CSS, or export a React or Vue component. |
| A screenshot | Compare a design layer with a screenshot or the rendered HTML. Drag the divider to check alignment or export a PNG of the highlighted differences. |

[Compare a design and its implementation](docs/guide.md#compare-and-review) · [Supported files and limits](docs/guide.md#bring-your-own-files)

## What v0.3.0 supports

- **Two-way editing** connects the static web preview and its HTML/CSS source. Your original design stays separate. React and Vue exports are component files that you can integrate into an app. Frameleaf cannot run full framework projects yet.
- **Local drafts** live in browser storage, with one design and one web draft per origin. Download backups before clearing site data or switching ports.
- **Static previews** disable scripts, form submissions and external resources. The design SDK may fetch fonts or icons. Exported pages can run their original scripts outside the preview. [Storage and preview details](docs/guide.md#storage-and-preview-boundaries)

## Development

Built with Vue, TypeScript, [OpenPencil](https://github.com/open-pencil/open-pencil) and [CodeMirror](https://codemirror.net/). See the [build and test instructions](docs/guide.md#development) and [roadmap](docs/guide.md#roadmap).

If an edit affects the wrong element, [report it](https://github.com/Jasper-Jiang01/frameleaf/issues) with a small HTML/CSS example, your browser version, viewport width and the result you expected. Remove private data first.

[MIT License](LICENSE) © Frameleaf contributors
