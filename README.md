# Frameleaf

一个基于 [OpenPencil](https://github.com/open-pencil/open-pencil) 的可视化前端工作台。在浏览器中导入设计稿或从空白画布绘制，选中图层即可查看 HTML、React 和 Vue 源码。

![Frameleaf 工作台，中央是可编辑的音乐播放器示例，左右分别是图层与属性面板](docs/editor.png)

## 本地启动

建议使用 Node.js 24 或 26、npm 和启用 WebGL 的新版桌面浏览器。

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

打开终端显示的本地地址。首次启动需要加载 CanvasKit 等 WebAssembly 资源。工作台无需账号、API 密钥或后端服务。

## 第一次使用

1. 首次打开会看到音乐播放器示例。展开左侧「歌曲信息」，选中「Distant Peaks」，在右侧修改文字，离开输入框后查看变化。
2. 选中最上层的 Music Player，打开「代码」，切换 HTML、React 或 Vue。可以复制当前文件，也可以下载包含关联资源的 ZIP。取消选择后会生成当前页的代码。
3. 点击左上角的新建图标，从空白画布开始。使用底部工具栏绘制画框、矩形、椭圆和文本。用左侧图层树选取嵌套元素。
4. 点击「导入文件」或拖入文件。点击「下载设计」可保存整个文档为 `.fig`，以后能重新打开。

| 输入 | 处理方式 |
| --- | --- |
| `.fig`、`.pen`（pen.dev）、`.sketch` | 解析为设计文档，替换当前画布。多页面文档可在左上角切换页面 |
| SVG | 插入当前画布，支持的形状可继续编辑 |
| PNG、JPEG、WebP | 插入位图图层，不会识别截图内的控件 |

**保存与隐私**  当前版本在浏览器 IndexedDB 中仅保留一份自动草稿，按站点地址隔离。新建或导入设计会替换草稿，清理站点数据也会移除它。重要文件请先下载备份，同时打开多个标签页可能互相覆盖。本项目没有上传设计稿的服务，底层 SDK 解析部分字体或图标时可能请求外部资源。

## 快捷键

| 操作 | 键位 |
| --- | --- |
| 选择、抓手、画框 | V、H、F |
| 矩形、椭圆、文本 | R、O、T |
| 适应画布、取消选择 | 1、Esc |
| 撤销、重做 | Ctrl / ⌘ + Z、Ctrl / ⌘ + Shift + Z |
| 创建副本、下载设计 | Ctrl / ⌘ + D、Ctrl / ⌘ + S |

## v0.1.0 的范围

- 画布和文件解析使用 OpenPencil 0.18.0，代码面板调用其 `layerCode` 接口。HTML 输出带样式的片段，React 与 Vue 输出组件文件。下载包需接入对应项目，尚未提供完整应用脚手架、业务逻辑或代码回写。
- 示例为可编辑的视觉设计，播放器控件没有音频播放逻辑。封面由项目内绘图函数生成，嵌入为位图。
- 复杂效果、字体、旧版 Sketch 文件及引用外部资源的设计可能有差异。单文件导入无法同时读取旁边的素材或库。大型文件加载、保存和导出可能需要较长时间。
- 桌面浏览器优先。后续计划包括完整工程导出、响应式布局优化和组件库映射。

## 开发与测试

```sh
npm run build
npm run preview
```

运行端到端测试前先执行构建。Playwright 会自行启动生产预览，默认使用本机 5387 端口。

```sh
npx playwright install chromium
npm test
```

若已安装 Google Chrome，可直接运行 `CHROME_CHANNEL=chrome npm test`（macOS / Linux）。`npm run format` 使用 Prettier 格式化源文件。

| 入口 | 职责 |
| --- | --- |
| `src/App.vue` | 编辑器、文件切换、图层和画布工具 |
| `src/Inspector.vue` | 选中图层的属性编辑 |
| `src/CodePanel.vue` | 代码生成、文件切换、复制和 ZIP 打包 |
| `src/files.ts` | 设计文件读写、草稿存储 |
| `src/sample.ts` | 示例场景和插画 |
| `tests/editor.spec.ts` | 浏览器交互、文件往返与导出测试 |

## 许可证

Frameleaf 使用 [MIT](LICENSE) 许可证。感谢 [OpenPencil](https://github.com/open-pencil/open-pencil)、[Vue](https://vuejs.org/)、[Lucide](https://lucide.dev/) 和 [Inter](https://rsms.me/inter/) 等开源项目。各依赖及字体按各自许可证分发。
