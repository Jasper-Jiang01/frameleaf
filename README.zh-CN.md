<div align="center">
  <img src="public/leaf.svg" width="48" alt="">
  <h1>Frameleaf</h1>
  <p><strong>点选网页元素，直接调样式。改了哪行 CSS，一眼就能看到。</strong></p>
  <p><a href="README.md">English</a> · 简体中文</p>
  <p><a href="#本地运行">本地运行</a> · <a href="#试着改一个按钮">跟做示例</a> · <a href="docs/guide.zh-CN.md">使用指南</a> · <a href="LICENSE">MIT 许可</a></p>
</div>

Frameleaf 是一款在浏览器里运行的本地 HTML 和 CSS 编辑器。选中网页里的按钮，在属性面板调整圆角，编辑器会跳到对应的 CSS 声明。直接改源码，网页预览和属性面板也会一起更新。无需注册或配置 API Key。

![在 Frameleaf 中把按钮圆角调到 24px、填充改为青绿色，再编辑 style.css 把按钮改回紫色。](docs/visual-css.gif)

*动图使用内置的 [Aurora 示例](examples/aurora)。也可以[查看静态截图](docs/studio.png)。*

## 本地运行

建议使用 Node.js 24 或 26、npm 和启用 WebGL 的桌面版 Chrome。当前界面语言为简体中文。

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

打开终端中 Vite 显示的本地地址。首次启动会加载 CanvasKit，随后显示音乐播放器设计稿。

## 试着改一个按钮

1. 点击顶部「分屏」，再点左下角「响应式示例」。如果已有网页草稿，请先下载备份，再确认替换。
2. 在「页面图层」选中 `.like`，在「圆角」输入 `24` 并按 Enter。编辑器会跳到 [style.css](examples/aurora/style.css) 中对应的声明。

   ```diff
   -  border-radius: 14px;
   +  border-radius: 24px;
   ```

3. 在「填充」输入 `#087e72` 并按 Enter。再到 CSS 编辑器中把颜色改回 `#6849e8`，观察按钮和属性面板一起变回紫色。
4. 点击「查看代码变更」核对修改，再用「下载网页」导出 ZIP。磁盘上的原文件保持不变。

**两个按钮用了同一个类，只想改其中一个怎么办？** 默认的「自动」模式遇到匹配多个元素的选择器时，会给选中的元素添加行内样式。如果希望一起改，选择「原规则」。[了解修改会写到哪里](docs/guide.zh-CN.md#修改会写到哪里)

## 用自己的文件开始

| 已有文件 | 可以做什么 |
| --- | --- |
| HTML 和 CSS | 同时导入文件，或打开静态网站文件夹。编辑文案和 24 项 CSS 属性，查看当前生效的媒体查询，按文件撤销修改。 |
| 设计稿 | 打开 `.fig`、`.pen`（pen.dev）或 `.sketch`，选中画框生成可编辑的 HTML 和 CSS，也可以导出 React 或 Vue 组件。 |
| 网页截图 | 将设计图层与截图或 HTML 渲染结果对比。拖动分界线核对边缘，也可以把高亮差异导出为 PNG。 |

[查看设计对比示例](docs/guide.zh-CN.md#想检查还原效果) · [支持的文件与导出限制](docs/guide.zh-CN.md#文件与导出)

## v0.3.0 支持范围

- **双向编辑**同步静态网页预览和 HTML/CSS 源码。原始设计稿单独保存。React 和 Vue 支持导出组件，需在自己的应用里使用，暂不支持运行完整框架工程。
- **本地草稿**保存在浏览器里。同一站点分别保留一份设计和一份网页草稿。清理站点数据或更换端口前，请先下载备份。
- **静态预览**禁用脚本、表单提交和外部资源。设计 SDK 可能请求字体或图标。导出的网页在工作台外打开时可能运行原有脚本。[了解草稿与预览边界](docs/guide.zh-CN.md#草稿与预览边界)

## 参与开发

Frameleaf 基于 Vue、TypeScript、[OpenPencil](https://github.com/open-pencil/open-pencil) 和 [CodeMirror](https://codemirror.net/) 构建。可以先看[构建与测试说明](docs/guide.zh-CN.md#参与开发)和[路线图](docs/guide.zh-CN.md#路线图)。

如果一次编辑改到了其他元素，欢迎[提交 Issue](https://github.com/Jasper-Jiang01/frameleaf/issues)。请附上能复现问题的最小 HTML/CSS 示例、浏览器版本、视口宽度和预期效果，记得先移除敏感信息。

[MIT License](LICENSE) © Frameleaf contributors
