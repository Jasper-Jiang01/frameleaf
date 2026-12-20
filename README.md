<div align="center">
  <img src="public/leaf.svg" width="54" alt="">
  <h1>Frameleaf</h1>
  <p><strong>从设计稿到网页，在同一个窗口里看效果、改源码、找差异。</strong></p>
  <p>本地优先 · HTML / CSS 实时编辑 · 设计还原检查 · MIT</p>
  <p>简体中文 · <a href="README.en.md">English</a></p>
  <p><a href="#快速开始">快速开始</a> · <a href="#试着改一个按钮">跟做示例</a> · <a href="#文件与导出">文件支持</a> · <a href="#路线图">路线图</a> · <a href="#参与开发">参与开发</a></p>
</div>

![Frameleaf 分屏工作台。点击预览中的收藏按钮，左侧选中 .like 图层，下方定位到第 21 行，右侧显示浏览器计算出的样式。](docs/studio.png)

**Frameleaf** 是一个在浏览器里运行的设计与前端工作台。你可以导入设计稿，生成第一版页面，也可以直接打开已有的 HTML 和 CSS。点一下网页上的按钮，编辑器就会选中对应的 HTML 标签。改完样式，切到手机宽度检查布局，最后把源码和本地资源一起下载。

设计师可以用它核对实现细节，前端开发者可以用它定位元素和检查改动。如果你正在用 AI 编程，也可以把生成的静态页面带进来，自己调整字号、间距和断点。日常编辑无需账号、API Key 或模型服务。

> **v0.2.1** 已支持网页元素定位、源码编辑和实时预览。网页属性栏显示浏览器计算值，目前只读。可视化修改 CSS、直接打开 Vue / React 工程仍在规划中。

## 快速开始

建议使用 Node.js 24 或 26、npm 和启用 WebGL 的桌面版 Chrome。首次启动需要加载 CanvasKit 等 WebAssembly 资源。

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

打开终端中 Vite 显示的本地地址。第一次启动会看到可编辑的音乐播放器。想先看一份独立网页，可以直接用浏览器打开 [examples/aurora/index.html](examples/aurora/index.html) 的本地副本，保留旁边的 [style.css](examples/aurora/style.css)。

## 试着改一个按钮

1. **打开示例**　点击顶部「分屏」，再点左下角「响应式示例」。如果已有网页草稿，先下载备份，再确认替换。
2. **找到源码**　保持箭头工具开启，点击画布里的 **Add to favorites**。左侧会选中 `.like`，底部会定位到 `<button>`，右侧显示实际宽高、圆角、颜色和布局。
3. **看看变化**　打开 `style.css`，找到 `.like`，把 `border-radius: 14px` 改为 `border-radius: 24px`。预览会自动更新。修改的是网页草稿，原始文件保留在磁盘上。
4. **换个尺寸**　切到 Mobile，再切回 Desktop。示例在宽度不超过 720px 时将封面和曲目从左右排列改为上下排列。也可以手动输入视口宽高。
5. **带走结果**　点击「查看代码变更」核对修改，必要时恢复当前文件。点击「下载网页」导出 ZIP，解压后打开 `index.html`。

![左右分屏下的 Mobile 预览，封面和曲目信息纵向排列，右侧为可编辑的 HTML](docs/mobile.png)

## 从哪里开始

### 已经有设计稿

点击「导入文件」打开设计文档，选中要实现的画框。在右侧「生成代码」中选择 HTML，再点击「在分屏中编辑 HTML / CSS」。Frameleaf 会将选区生成为网页草稿，分离出 `index.html`、`style.css` 和图片资源。

没有网页草稿时，直接进入「代码」或「分屏」也会从当前选区生成页面。已有草稿时会继续上次编辑。要换一份设计重新生成，请通过「生成代码」明确替换。

<details>
<summary>查看设计画布</summary>

![音乐播放器示例的图层、设计画布和属性面板](docs/editor.png)

</details>

### 已经有网页源码

- **同一目录的文件**　用「导入文件」同时选中 HTML、CSS 和引用的图片，或一起拖入工作台。
- **带子目录的网站**　进入「分屏」，点左侧「网页文件」旁的文件夹图标，选择静态网站根目录。保留相对路径后，诸如 `styles/main.css` 和 `../images/cover.png` 的引用才能正确匹配。
- **只有 CSS**　导入后自动创建含 `.submit` 按钮的测试页面。也可以新建样式表，在编辑区点击「关联到 …」给当前页面补上 `<link>`。
- **多页站点**　默认优先打开名为 `index.html` 或 `index.htm` 的页面。在文件树或编辑器标签中点击另一个 HTML 文件即可切换入口。

### 想检查还原效果

从「设计」点击「对比」，检查图层与自动生成的 HTML。从「代码」或「分屏」点击「对比」，检查设计图层与当前网页草稿。对比按所选图层的尺寸渲染，适合核对同一区域。

![左侧为设计稿，右侧为可以继续修改的网页草稿](docs/compare.png)

| 视图 | 用法 |
| --- | --- |
| 并排 | 同时查看原稿和实现，检查排版、内容和图片 |
| 滑动 | 拖动分界线，核对两边的边缘是否对齐 |
| 差异 | 查看粉色高亮，悬停读取坐标及两侧颜色，调节容差或导出 PNG |
| 预览 | 单独看实现效果，支持适应窗口及原始尺寸 |

还可以点「导入截图」，加载已上线页面的 PNG、JPEG 或 WebP。请先裁掉浏览器边框，保留图层原尺寸或其 2 倍、3 倍。例如 336 × 568 的播放器可以用 672 × 1136 的截图。截图仅在本次对比中使用。

<details>
<summary>差异比例如何计算？</summary>

![高亮显示超出容差的像素，悬停可取色](docs/diff.png)

两张图按白底合成并统一为 1 倍尺寸。当任一 RGB 通道的差值超过容差（默认 24，范围 0–255），这个像素就会计入差异比例。缩放只改变显示。

静态 HTML 通过 SVG 的 foreignObject 重新栅格化。字体、抗锯齿和图片压缩都可能造成高亮。该比例表示变化的像素占比，不能据此判断布局错误数量。复杂页面可优先使用真实截图。单个对比区域最多 800 万像素，单边最多 8192 px。

</details>

## 工作台操作

| 入口 | 操作 |
| --- | --- |
| 设计 | 绘制画框、形状和文字，编辑图层属性，导出设计或生成源码 |
| 代码 | 专注编辑 HTML / CSS，使用语法高亮、查找、撤销重做和多文件标签 |
| 分屏 | 对照真实网页和源码。拖动分隔条调整比例，双击复位，桌面端可切换上下或左右分屏 |
| 对比 | 在设计与实现之间核对视觉差异 |
| 运行 | 网页模式下在整个工作区查看静态页面，设计模式下打开图层预览。按 Esc 返回 |

**快捷键**　设计画布中用 V / H 切换选择与抓手，F / R / O / T 绘制画框、矩形、椭圆和文字，1 适应画布，Esc 取消选择。⌘ / Ctrl + Z 撤销，⌘ / Ctrl + Shift + Z 重做。⌘ / Ctrl + S 在设计模式下载设计，在源码编辑器中下载当前文件。

## 文件与导出

| 输入 | 当前支持范围 | 输出 |
| --- | --- | --- |
| `.fig`、`.pen`（pen.dev）、`.sketch` | 设计文档、图层和页面，复杂效果与外部库可能有差异 | `.fig` 设计文件 |
| SVG、PNG、JPEG、WebP | 设计模式下插入图片，部分 SVG 可继续编辑，位图保留为图片 | 随设计或网页资源一起导出 |
| HTML、HTM、CSS | 编辑静态网页和多页入口，支持常用本地样式表、相对路径和媒体查询 | 当前文件或网页 ZIP |
| 网页资源 | PNG、JPEG、WebP、GIF、AVIF、SVG、WOFF、WOFF2 | 在网页 ZIP 中保留导入路径 |
| 设计选区 | 使用 OpenPencil 生成 HTML 片段、React TSX 或 Vue 单文件组件 | 通过「生成代码」复制或下载对应源码 ZIP |

网页导入每次最多 300 个受支持文件、合计 40 MB。文件夹导入会跳过隐藏路径、`node_modules` 和不支持的类型。网页 ZIP 只包含工作台已导入或创建的文件。React 和 Vue 输出需接入对应应用，当前无法运行完整框架工程。

## 草稿与预览边界

- **两份独立草稿**　同一站点的 IndexedDB 分别保留一份设计和一份网页。刷新后先进入设计，再点「分屏」继续编辑网页。切换模式不会重新生成代码。设计与网页间的修改不会自动互相回写。
- **保留备份**　更换端口、清理站点数据或同时打开多个标签页可能影响草稿。重要工作请下载 `.fig` 和网页 ZIP。网页「代码变更」的比较基准是生成或导入时的内容，与 Git 提交记录独立。
- **本地处理**　工作台没有上传设计和源码的后端。底层设计 SDK 解析字体或图标时可能请求外部资源。
- **静态预览**　网页预览在沙箱 iframe 中运行，禁用脚本、表单提交和外部资源。预览会处理本地文件引用，导出的源码保留原始引用和用户编辑。外部脚本和原有内联脚本在工作台外打开时可能执行，请只运行可信文件。

## 路线图

| 版本 | 重点 | 状态 |
| --- | --- | --- |
| v0.1 | 设计画布、设计稿导入、HTML / React / Vue 出码 | 已发布 |
| v0.2 | HTML 预览、截图对比、像素差异检查 | 已发布 |
| v0.2.1 | HTML / CSS 工作区、分屏编辑、源码定位、代码变更 | 当前版本 |
| v0.3 | 从属性面板修改 CSS，同步到源码并可撤销 | 计划中 |
| v0.4–v0.5 | 分阶段接入 Vue、React 组件与工程 | 计划中 |
| v0.6–v0.7 | 设计稿与真实项目关联、差异定位、组件库映射 | 计划中 |
| v0.8 及以后 | GitHub 协作、CLI 与编程工具集成 | 探索中 |

## 参与开发

Frameleaf 使用 Vue 3、TypeScript 和 Vite 构建。设计画布由 [OpenPencil](https://github.com/open-pencil/open-pencil) 提供，源码编辑使用 [CodeMirror](https://codemirror.net/)，网页使用 parse5 解析。测试由 Playwright 驱动。

```sh
npm run build
npx playwright install chromium
npm test
```

测试会在本机 5387 端口启动生产预览。macOS 或 Linux 上已安装 Google Chrome 时，可改用 `CHROME_CHANNEL=chrome npm test`。如需手动检查构建结果，运行 `npm run preview`。

| 想修改的模块 | 从这里读起 |
| --- | --- |
| 设计画布和代码生成 | [App.vue](src/App.vue) · [Inspector.vue](src/Inspector.vue) · [CodePanel.vue](src/CodePanel.vue) |
| 文件、草稿与网页导出 | [project.ts](src/web/project.ts) · [useProject.ts](src/web/useProject.ts) |
| 分屏、源码定位与编辑器 | [Studio.vue](src/web/Studio.vue) · [SourceEditor.vue](src/web/SourceEditor.vue) · [render.ts](src/web/render.ts) |
| 视觉对比 | [Review.vue](src/Review.vue) · [preview.ts](src/preview.ts) |
| 示例与回归测试 | [Aurora](examples/aurora) · [浏览器测试](tests) |

欢迎提交 [Issue](https://github.com/Jasper-Jiang01/frameleaf/issues) 或 Pull Request。报告还原问题时，请附上浏览器版本、视口尺寸、最小可复现文件和预期截图，先移除敏感内容。修改导入、导出或编辑行为时，建议一起补上对应的浏览器用例。

[MIT License](LICENSE) © Frameleaf contributors。第三方依赖与字体遵循各自的许可证。
