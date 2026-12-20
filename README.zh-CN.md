<div align="center">
  <img src="public/leaf.svg" width="48" alt="">
  <h1>Frameleaf</h1>
  <p><strong>点选网页元素，直接调样式。改了哪行 CSS，一眼就能看到。</strong></p>
  <p><a href="README.md">English</a> · 简体中文</p>
  <p><a href="#本地运行">本地运行</a> · <a href="#编辑-vue-工程">Vue 工程</a> · <a href="#试着改一个按钮">跟做示例</a> · <a href="docs/guide.zh-CN.md">使用指南</a> · <a href="LICENSE">MIT 许可</a></p>
</div>

Frameleaf 是一款在浏览器里运行的本地 Vue 3、HTML 和 CSS 编辑器。选中网页里的按钮，在属性面板调整圆角，编辑器会跳到对应的 CSS 声明。直接改源码，网页预览和属性面板也会一起更新。无需注册或配置 API Key。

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

## 编辑 Vue 工程

**v0.4.0 新增**　点击「导入项目」选择工程根目录，或用「导入文件」打开 ZIP、单个 `.vue` 文件。导入后可以先读代码，再决定是否运行。

![在画布选中收藏按钮，右侧将圆角改为 24px，底部同步更新 TrailCard.vue 的 scoped 样式](docs/vue-studio.png)

1. 点击「分屏」→「Vue 示例」→「信任并预览」。如果已有网页草稿，请先下载备份再确认替换。
2. 在画布点击 **Save trail**。虽然当前页面是 [Explore.vue](examples/vue-trails/src/pages/Explore.vue)，编辑器会直接定位到按钮所在的 [TrailCard.vue](examples/vue-trails/src/components/TrailCard.vue)。将「圆角」改为 `24` 并按 Enter，观察组件的 `<style scoped>` 中高亮的 `border-radius: 24px`。
3. 在代码里把圆角改成 `1rem`，观察预览和属性面板一起更新。点击「交互预览」，收藏路线后进入 **Saved**。点击「返回选取」，就能继续编辑收藏页的图层。
4. 在「查看代码变更」核对修改，点击「下载工程」导出源码 ZIP。磁盘上的原文件保持不变。

[Vue 工程与依赖加载指南](docs/guide.zh-CN.md#vue-工程) · [可独立运行的示例工程](examples/vue-trails)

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
| Vue 3 工程 | 搜索项目文件、编辑模板、脚本和样式，切换整个应用或单个组件预览。内置 Vue Router 和 Pinia。 |
| HTML 和 CSS | 同时导入文件，或打开静态网站文件夹。编辑文案和 24 项 CSS 属性，查看当前生效的媒体查询，按文件撤销修改。 |
| 设计稿 | 打开 `.fig`、`.pen`（pen.dev）或 `.sketch`，选中画框生成可编辑的 HTML 和 CSS，也可以导出 React 或 Vue 组件。 |
| 网页截图 | 将设计图层与截图或 HTML 渲染结果对比。拖动分界线核对边缘，也可以把高亮差异导出为 PNG。 |

[查看设计对比示例](docs/guide.zh-CN.md#想检查还原效果) · [支持的文件与导出限制](docs/guide.zh-CN.md#文件与导出)

## v0.4.0 支持范围

- **双向编辑**支持 Vue 模板、组件内样式、外部 CSS 和静态 HTML。复用模板的修改会影响多个实例。动态绑定请在代码中调整，原始设计稿单独保存。
- **Vue 预览**经确认后在沙箱中运行可信项目，适用于常见 Vue 3 与 Vite 目录结构。额外依赖可[在本地打包](docs/guide.zh-CN.md#加载额外依赖)。服务端渲染、自定义 Vite 插件和 React 工程暂不支持预览。
- **本地草稿**保存在浏览器里。同一站点分别保留一份设计和一份网页草稿。清理站点数据或更换端口前，请先下载备份。
- **静态预览**禁用脚本、表单提交和外部资源。设计 SDK 可能请求字体或图标。导出的网页在工作台外打开时可能运行原有脚本。[了解草稿与预览边界](docs/guide.zh-CN.md#草稿与预览边界)

## 参与开发

Frameleaf 基于 Vue、TypeScript、[OpenPencil](https://github.com/open-pencil/open-pencil) 和 [CodeMirror](https://codemirror.net/) 构建。可以先看[构建与测试说明](docs/guide.zh-CN.md#参与开发)和[路线图](docs/guide.zh-CN.md#路线图)。

如果一次编辑改到了其他元素，欢迎[提交 Issue](https://github.com/Jasper-Jiang01/frameleaf/issues)。请附上能复现问题的最小 Vue 或 HTML/CSS 示例、浏览器版本、视口宽度和预期效果，记得先移除敏感信息。

[MIT License](LICENSE) © Frameleaf contributors
