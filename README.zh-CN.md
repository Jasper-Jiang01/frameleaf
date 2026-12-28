<div align="center">
  <img src="public/leaf.svg" width="48" alt="Frameleaf">
  <h1>Frameleaf</h1>
  <p><strong>别再为了挪 4px 间距跟 AI 来回废话 5 轮了。</strong></p>
  <p>直接在正在运行的 <strong>React、Vue 与 Tailwind CSS</strong> 页面上可视化精修样式，原地写回<strong>最小源码 Diff</strong>，或一键把精确组件行号与视觉意图喂给 <strong>Cursor / Claude Code</strong>。</p>
  <p>
    <a href="https://jasper-jiang01.github.io/frameleaf/?lang=zh&demo=aurora&mode=split"><strong>⚡ 在线体验分屏 Demo</strong></a> ·
    <a href="#30-秒快速上手">快速上手</a> ·
    <a href="#2-原地悬浮胶囊与-vite-插件">Vite 插件</a> ·
    <a href="#3-接入-claude-code--cursor-mcp">MCP 服务</a> ·
    <a href="docs/guide.zh-CN.md">详细指南</a> ·
    <a href="README.md">English</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License">
    <img src="https://img.shields.io/badge/runtime_deps-0-7c3aed.svg" alt="0 运行时依赖">
    <img src="https://img.shields.io/badge/local--first-纯本地免登录-0f172a.svg" alt="纯本地运行">
  </p>
</div>

---

```sh
npx frameleaf
```

在任意前端项目根目录敲一行命令：自动探测本机正在跑的 `localhost` 开发服务器（`5173`、`3000` 等），**0 运行时依赖**秒开。在真实页面上点选元素微调间距、圆角、字号、配色与文案，直接生成干净的 **1 行源码 Diff** 落盘并触发原生热更新（HMR）。

![在 localhost 原页面按住 Alt+Click 呼出悬浮胶囊微调 Tailwind 并原地写回 1 行最小 Diff](docs/hud-demo-en.gif)

![在分屏模式可视化调整圆角与颜色，底部 CSS 源码逐行实时联动](docs/visual-css.gif)

---

## 为什么做 Frameleaf？

用 `Claude Code`、`Cursor`、`Codex` 写前端前 90% 爽快无比，但**最后 10% 的视觉打磨**最折磨人：为了调一个按钮内边距、卡片圆角或移动端字号，用自然语言跟 AI 拉扯五轮，既费 Token 又容易改崩旁边的业务逻辑。

Frameleaf 专为打通这“最后一公里”设计，不接管工程架构，更不做臃肿的低代码平台：

- **🎯 原地最小 Diff 写回（Tailwind / Scoped CSS / JSX）**：可视化修改自动反向追踪源码，精准替换冲突的静态 Tailwind 原子类（支持 `cn()` / `clsx()` / `twMerge()` 首参静态类）、Vue `<style scoped>` 或独立 CSS 规则，完整保留原有代码格式、注释与业务逻辑。
- **🫧 原地悬浮微调胶囊（`Alt + Click`）**：无需离开你正在调试的 `localhost:5173` 标签页。按住 `Alt / Option + 点击` 任意元素即可呼出 Shadow DOM 隔离浮层，支持 `↑`/`↓`（配合 `Shift` 按 `4px` 步进）丝滑微调并实时落盘。
- **🤖 AI 编程黄金搭档（一键复制上下文 + `--mcp`）**：遇到动态类名表达式或多个组件实例复用同一模板？自动阻断危险误写，支持**一键复制**（或通过 **`npx frameleaf --mcp`** 直连）把精确 `文件路径:行号`、React Fiber / Vue 组件链路、源码片段与视觉前后对比直接喂给 AI。
- **🔬 完整分屏工作台（深度审查与设计比对）**：随时一键切入完整 Studio，支持 `桌面 ⇄ 手机` 断点速切、逐项勾选导出标准 `git apply` `.patch` 补丁、三方合并同步，以及设计稿（`.fig` / `.pen` / `.sketch`）与真实网页像素级重叠对比。

![在完整分屏工作台中选中 Vue 组件按钮并同步定位 TrailCard.vue 的 scoped 样式](docs/vue-studio.png)

---

## 30 秒快速上手

### 1. 零配置 CLI（支持任意 React / Next.js / Vue / Nuxt / Vite / HTML 项目）

先照常启动你项目的本地开发服务器，然后在项目根目录运行：

```sh
npx frameleaf
```

- 默认启动预连接好的完整可视化工作台；想直接留在原页面使用悬浮胶囊可加 `--hud`：
  ```sh
  npx frameleaf . --url http://localhost:3000 --hud
  ```

### 2. 原地悬浮胶囊与 Vite 插件

在 `vite.config.ts` 中加入两行配置（`apply: 'serve'` 仅开发环境生效，**生产打包 0 体积侵入**）：

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import frameleaf from 'frameleaf/vite'

export default defineConfig({
  plugins: [react(), frameleaf()]
})
```

打开你的 `http://localhost:5173`：
1. 按住 **`Alt / Option + 点击`** 页面任意元素（或点击右下角 `Frameleaf` 胶囊上的 **点选微调**）。
2. 直接调整 `内边距`、`外边距`、`间距`、`圆角`、`字号`、`颜色` 或 `文本`。
3. 点 **写回源码 Diff** 秒级触发本地 HMR；动态组件点 **复制给 AI** 粘贴给 Cursor / Claude Code；需要深度审查点 **完整工作台 ↗**。

### 3. 接入 Claude Code / Cursor MCP

配置一次 MCP，让你的 AI 编程助手直接读取你刚刚在浏览器里点选的元素与微调草稿，连复制粘贴都省掉：

```json
{
  "mcpServers": {
    "frameleaf": {
      "command": "npx",
      "args": ["frameleaf", "--mcp"]
    }
  }
}
```

内置 `get_selected_element`、`get_visual_handoff_prompt` 与 `inspect_project_ui_stack` 三个工具，纯 Node 原生实现，0 外部依赖。

---

## 技术栈支持矩阵

| 工程与样式组合 | 支持能力 | 说明 |
| :--- | :--- | :--- |
| **React / Vue / HTML + Tailwind CSS** | **静态原子类原地读写** | 智能替换冲突的间距/圆角/字号/配色类（含 `cn`、`clsx`、`twMerge` 基础类），动态表达式自动只读保护防误写 |
| **React 19 + CSS / JSX `style={{}}`** | **完整双向可视化 + 源码** | 自动解析 React Fiber 组件名与源码行号，支持行内样式与 CSS 最小 Diff |
| **Vue 3 + CSS / `<style scoped>`** | **完整双向可视化 + 源码** | 支持组件路径追踪（`App → Explore → TrailCard`）、多实例切换导航与 Scoped 样式直达 |
| **Next.js / Nuxt / Sass / CSS Modules** | **本地 Dev Server 实时桥接** | 本机回环代理 100% 真实渲染私有组件库与后端接口，乐观并发校验安全落盘触发 HMR |
| **静态 HTML + CSS / 矢量设计稿** | **独立浏览器工作台** | 免环境直接拖入文件夹/ZIP，支持媒体查询检视、`.fig` / `.pen` / `.sketch` 解析与像素级走查对比 |

![可视化工作台图层树、画布拖拽手柄与右侧设计属性面板](docs/visual-studio.png)

---

## 克制与边界（Non-Goals）

- **100% 纯本地运行**：无需注册账号、无云端上传、不绑定任何大模型 API Key，商业未发布项目也能放心使用。
- **绝不绑架工程架构**：不做低代码建站平台，你导出的永远是干净纯粹的原生源码与标准 Git 补丁。
- **安全优先于炫技**：选中共享类名或多实例模板时主动高亮提示影响范围；遇到无法安全隔离的动态代码时明确提示转交 AI 或手动确认，绝不静默改坏其他页面。

---

## 本地开发与测试

需要 Node.js 20+ 与 npm：

```sh
git clone https://github.com/Jasper-Jiang01/frameleaf.git
cd frameleaf
npm ci
npm run dev
```

执行生产构建与端到端 Playwright 测试：

```sh
npm run build
CHROME_CHANNEL=chrome npm test
```

更多快捷键、多实例选择与 `.patch` 选择性导出技巧请查阅 [详细使用指南](docs/guide.zh-CN.md)。

## 开源协议

基于宽松的 [MIT License](LICENSE) 开源 © Jasper Jiang and Frameleaf contributors。
