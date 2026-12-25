<div align="center">
  <img src="public/leaf.svg" width="48" alt="">
  <h1>Frameleaf</h1>
  <p><strong>让设计师直接修改真实网页，开发者可以逐行检查变更。</strong></p>
  <p><a href="README.md">English</a> · 简体中文</p>
  <p><a href="https://jasper-jiang01.github.io/frameleaf/?demo=aurora"><strong>在线体验 Live Demo</strong></a> · <a href="#本地运行">本地运行</a> · <a href="#编辑-vue-工程">Vue 工程</a> · <a href="#试着改一个按钮">跟做示例</a> · <a href="docs/guide.zh-CN.md">使用指南</a> · <a href="LICENSE">AGPL-3.0 许可</a></p>
</div>

Frameleaf 是一个在浏览器本地运行的开源可视化工作台。打开已有的 **React 19、Vue 3 或 HTML/CSS（含 Tailwind CSS）** 项目，在画布上点选按钮、文字或容器，直接拖拽尺寸、调整圆角、颜色、间距与布局。修改保存在项目草稿里，支持逐项勾选导出 `git apply` 补丁、三方合并新版工程或导出完整 ZIP。无需账号或 API Key。

![在可视化工作台选中 Save trail，将圆角调整为 24px，左侧为页面图层，右侧为设计属性](docs/visual-studio.png)

## 快速找到要改的图层

| 遇到的情况 | 试试这样选 |
| --- | --- |
| 图层太多 | 在左侧搜索按钮文案、标签、CSS 类名或 ID。搜索结果保留父级，按 Enter 选中第一个匹配项。 |
| 只能点到按钮里的图标 | 按住 Alt / Option 点击选父级，或右键从当前位置的候选图层中选择。悬停可预览范围，紫色选框显示实际尺寸。 |
| 不知道按钮属于哪个组件 | 在 Vue 项目中切换到「组件」，或沿右侧的 `App → Explore → TrailCard` 路径定位。双击组件行可以只看这个实例的图层。 |
| 同一个组件出现多次 | 用「上一个实例」「下一个实例」逐个检查。聚焦只改变列表显示，编辑共享模板仍可能影响全部实例。 |

[图层导航、快捷键与组件范围](docs/guide.zh-CN.md#图层与组件导航)

## 不打开代码面板，改一个真实按钮

试着给 [Trailnotes](examples/vue-trails) 的收藏按钮换个圆角。

1. 点击左上角 Frameleaf，选择「Trails · Vue 3」。确认信任这个示例后，点击「信任并预览」。也可以用「导入项目」打开自己的文件夹。
2. 点击画布上的 **Save trail**，在右侧把「圆角」从 `12px` 改成 `24`，按 Enter。点到按钮内的文字或图标时，可通过画布底部的图层路径选回父元素。
3. 用工具栏撤销、重做，切换 **Mobile** 检查窄屏效果。进入「交互预览」，确认收藏按钮仍然可用。
4. 点击「查看修改」，核对按钮的圆角变化和目标文件，选择「导出 ZIP」。导入的原目录保持不变。

在设计或分屏模式修改网页属性与静态文本后，停顿约 550 毫秒即可同步到工作台源码。同步保留画布选区、当前文件和撤销记录。写回本地目录仍需确认。

开发者可随时切到「分屏」查看 [TrailCard.vue](examples/vue-trails/src/components/TrailCard.vue) 的局部样式，或直接编辑源码。三种项目模式共用一份草稿和撤销记录。「设计」用于独立的设计稿。

## 本地运行

建议使用 Node.js 22+、npm 和启用 WebGL 的桌面版 Chrome。界面支持通过顶栏一键切换 **简体中文 / English**（也支持 `?lang=en` / `?lang=zh`）。

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

也可以一键启动本地工作台并自动连接你的本地 Dev Server（省略 `--url` 时会自动探测 `5173`、`5174`、`3000` 等常见本地端口，无需手动复制 token）：

```sh
npm run build
node bin/frameleaf.mjs /你的项目路径
# 或显式指定地址：
node bin/frameleaf.mjs /你的项目路径 --url http://localhost:5174
```

打开终端中打印的本地地址即可开始使用。

## 编辑 Vue 工程

点击「导入项目」选择工程根目录，或用「导入文件」打开 ZIP、单个 `.vue` 文件。导入后可以先读代码，再决定是否运行。

![在画布选中收藏按钮，右侧将圆角改为 24px，底部同步更新 TrailCard.vue 的 scoped 样式](docs/vue-studio.png)

1. 点击「分屏」→「Vue 示例」→「信任并预览」。
2. 在画布点击 **Save trail**。虽然当前页面是 [Explore.vue](examples/vue-trails/src/pages/Explore.vue)，编辑器会直接定位到按钮所在的 [TrailCard.vue](examples/vue-trails/src/components/TrailCard.vue)。将「圆角」改为 `24` 并按 Enter，观察组件的 `<style scoped>` 中高亮的 `border-radius: 24px`。
3. 在代码里把圆角改成 `1rem`，观察预览和属性面板一起更新。点击「交互预览」，收藏路线后进入 **Saved**。点击「返回选取」，就能继续编辑收藏页的图层。
4. 在「查看代码变更」核对修改，点击「下载工程」导出源码 ZIP。磁盘上的原文件保持不变。

[Vue 工程与依赖加载指南](docs/guide.zh-CN.md#vue-工程) · [可独立运行的示例工程](examples/vue-trails)

## 试着改一个按钮

![在 Frameleaf 中把按钮圆角调到 24px、填充改为青绿色，再编辑 style.css 把按钮改回紫色。](docs/visual-css.gif)

*动图使用内置的 [Aurora 示例](examples/aurora)。也可以[查看静态截图](docs/studio.png)。*

1. 点击顶部「分屏」，再点左下角「响应式示例」。
2. 在「页面图层」选中 `.like`，在「圆角」输入 `24` 并按 Enter。编辑器会跳到 [style.css](examples/aurora/style.css) 中对应的声明。

   ```diff
   -  border-radius: 14px;
   +  border-radius: 24px;
   ```

3. 在「填充」输入 `#087e72` 并按 Enter。再到 CSS 编辑器中把颜色改回 `#6849e8`，观察按钮和属性面板一起变回紫色。
4. 点击「查看代码变更」核对修改，再用「下载网页」导出 ZIP。磁盘上的原文件保持不变。

**两个按钮用了同一个类，只想改其中一个怎么办？** 默认的「自动」模式遇到匹配多个元素的选择器时，会给选中的元素添加行内样式。如果希望一起改，在分屏选择「原规则」，在可视化模式选择「共享样式」。[了解修改会写到哪里](docs/guide.zh-CN.md#修改会写到哪里)

## 用自己的文件开始

| 已有文件 | 可以做什么 |
| --- | --- |
| Vue 3 工程 | 搜索项目文件、编辑模板、脚本和样式，切换整个应用或单个组件预览。内置 Vue Router 和 Pinia。 |
| HTML 和 CSS | 同时导入文件，或打开静态网站文件夹。编辑文案和 24 项 CSS 属性，查看当前生效的媒体查询，按操作顺序跨文件撤销修改。 |
| 设计稿 | 打开 `.fig`、`.pen`（pen.dev）或 `.sketch`，选中画框生成可编辑的 HTML 和 CSS，也可以导出 React 或 Vue 组件。 |
| 网页截图 | 将设计图层与截图或 HTML 渲染结果对比。拖动分界线核对边缘，也可以把高亮差异导出为 PNG。 |

[查看设计对比示例](docs/guide.zh-CN.md#想检查还原效果) · [支持的文件与导出限制](docs/guide.zh-CN.md#文件与导出)

## v1.0.2 支持矩阵与核心能力

| 工程与样式组合 | 当前支持级别 | 说明 |
| :--- | :--- | :--- |
| 静态 HTML + 普通 / 内嵌 CSS | **完整双向编辑** | 支持图层树、媒体查询、拖拽手柄、按项 `.patch` 与 ZIP 导出 |
| Vue 3 + Vite + 普通 / Scoped CSS | **完整双向编辑** | 内置 Vue 3、Vue Router 4、Pinia 3，支持组件路径与多实例导航 |
| React 19 + Vite + 普通 CSS / JSX 行内样式 | **完整双向编辑** | 内置 React 19 运行时，支持 Fiber 组件路径、`style={{ ... }}` 与普通 CSS 最小 diff |
| React / Vue / HTML + Tailwind CSS | **静态原子类原地读写** | 零网络沙箱自动合成预览样式，17 项高频属性原地替换冲突类；动态 `className={...}` / `:class` 只读防误写 |
| 复杂依赖 / Sass / Less / CSS Modules / 后端接口 | **本地桥接 + 导入诊断** | 导入前自动诊断缺省依赖与语法限制；支持 `npm run bridge -- <项目目录>` 本地乐观并发写回 |
| 服务端渲染（SSR）/ 自定义 Vite 构建插件 | **本地开发服务器** | 启动可信项目后，在 Frameleaf 目录运行 `npm run bridge -- /path/to/project --url http://127.0.0.1:3000`（替换路径与端口），点「连接本地开发服务器」填写地址和令牌。沙箱不执行服务端代码。 |

### v1.0 新增工作流能力
- **导入诊断与防误写**：导入前自动扫描框架、Tailwind、缺失依赖、预处理器与动态绑定；选中共享模板或公共规则时在画布高亮全部受影响实例，点击「仅此实例」时阻断不可隔离的写入。
- **精确画布操作**：选中元素自带右/底/右下角尺寸拖拽手柄，整次拖动合并为 1 次撤销；右侧提供盒模型摘要条与桌面/手机双断点一键翻转。
- **按项交付与三方同步**：在「查看修改」中逐项勾选保留/丢弃并导出标准 `git apply` 补丁（`.patch`）和中文摘要；同事或 AI 更新工程后，点「同步新版」执行行级三方合并，标出冲突并保留全部非冲突修改与新业务逻辑。
- **AI 协同交接**：点击「AI 协同」填写新需求与多状态验收清单，一键复制含精确文件行号、组件路径、源码片段与修改红线的结构化上下文给 Codex / Claude Code。

## 明确不做（Non-Goals）

Frameleaf 保持克制，专注做「已有前端项目的本地可视化精修与最小 Diff 交付」：
- **不做云端账号与多人协同**：所有源码与草稿均留在本地浏览器和磁盘中。
- **不做全量低代码建站**：直接读写你的真实源码，不接管你的工程架构。
- **不做内置大模型套壳**：通过结构化上下文交接，配合你自己的 Codex / Claude Code / Cursor 使用。
- **不做服务端 SSR 沙箱**：Next.js / Nuxt / 含后端接口的项目请直接使用本地 Dev Server 桥接。

## 参与开发

Frameleaf 宿主工作台基于 React 19、TypeScript 与 Vite 构建，内置 CanvasKit 矢量设计画布、Vue 3 / React 19 项目运行时预览和 [CodeMirror](https://codemirror.net/) 源码编辑。可以先看[构建与测试说明](docs/guide.zh-CN.md#参与开发)和[路线图](docs/guide.zh-CN.md#路线图)。

如果一次编辑改到了其他元素，欢迎[提交 Issue](https://github.com/Jasper-Jiang01/frameleaf/issues)。请附上能复现问题的最小 Vue 或 HTML/CSS 示例、浏览器版本、视口宽度和预期效果，记得先移除敏感信息。

## 开源协议与商业授权

Frameleaf 采用 **AGPL-3.0 + 商业双许可** 模式：

**使用 Frameleaf 编辑和导出的项目源码、补丁与资源完全归你所有，不受 AGPL-3.0 任何约束。**

- **开源使用（AGPL-3.0）**：遵循 [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)。个人、开源社区与团队可免费使用和修改；若对修改后的版本进行分发或部署为在线服务（SaaS），须同样以 AGPL-3.0 开源全部修改源码。
- **商业授权**：如需在闭源或专有商业产品中集成、二次开发或托管 Frameleaf（免除 AGPL-3.0 传染开源义务），请通过 [GitHub](https://github.com/Jasper-Jiang01/frameleaf) 联系项目维护者获取商业授权。
- **品牌与商标**：Frameleaf 名称与 Logo 受 [TRADEMARKS.md](TRADEMARKS.md) 保护，衍生项目请更换名称与图标。

© Frameleaf contributors
