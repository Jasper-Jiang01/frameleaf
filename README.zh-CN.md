<div align="center">
  <img src="public/uitune.svg" width="52" alt="uitune">
  <h1>uitune</h1>
  <p><strong>开发阶段在代码轻量接入，在开发环境下 60fps 动态微调 UI，并实时同步 1 行最小源码 Diff 与多端热更新。</strong></p>
  <p>别再为了挪 4px 间距跟 AI 来回拉扯 5 轮了。在工程开发配置中一行接入（<strong>生产构建 0 字节</strong>），直接在运行中的 <strong>Web 开发页</strong>、<strong>Tauri / Electron 客户端</strong> 或 <strong>手机真机</strong> 上点选滑动调参，松手即实时写回源码并触发 HMR。</p>
  <p>
    <a href="https://jasper-jiang01.github.io/uitune/?lang=zh"><strong>⚡ 在线实操交互 Demo</strong></a> ·
    <a href="#核心研发工作流三步闭环">三步研发闭环</a> ·
    <a href="#第-1-步开发阶段代码接入生产环境-0-字节">代码接入指南</a> ·
    <a href="#跨端实时同步桌面客户端与手机真机">客户端与手机联调</a> ·
    <a href="#接入-claude-code--cursor-mcp">MCP 服务</a> ·
    <a href="README.md">English</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License">
    <img src="https://img.shields.io/badge/runtime_deps-0-7c3aed.svg" alt="0 运行时依赖">
    <img src="https://img.shields.io/badge/prod_bundle-0_bytes-0284c7.svg" alt="生产环境 0 字节">
    <img src="https://img.shields.io/badge/package_size-%3C_65_KB-0f172a.svg" alt="压缩包小于 65 KB">
  </p>
</div>

---

```sh
npm i -D uitune
```

```ts
// vite.config.ts — 仅开发环境生效（apply: 'serve'），生产构建 0 字节侵入
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [react(), uitune()]
})
```

**0 运行时外部依赖 · 生产打包 0 字节 · 开发环境实时热更同步 · 100% 纯本地免登录。**

![在开发环境中点选元素显示盒模型色块、左右滑动标签丝滑调参并实时写回 1 行 Tailwind Diff](docs/uitune-hero.gif)

---

## 核心研发工作流（三步闭环）

1. **开发阶段代码接入（生产 0 字节）**：前端开发在工程中安装 `npm i -D uitune`，通过 `uitune/vite` 插件或 `import('uitune/client')` 接入开发环境。编译期自动注入精准 `文件:行号` 锚点，生产环境构建自动剥离为 **0 字节**。
2. **在开发环境下动态修改**：照常运行 `npm run dev`（或 `tauri dev`），直接在你真实的开发端口（`localhost:5173`、`localhost:3000`、客户端窗口或局域网手机端）点选任意元素，按住 `内边距 ↔`、`圆角 ↔`、`字号 ↔` 左右滑动 **60fps** 动态调参、换色或改文案。
3. **实时同步源码与跨端 HMR**：**无需手动点击保存按钮**——滑动松手或点击预设即自动向真实源码写回 **1 行最小 Diff**（原生支持 Tailwind、`cn()`、Vue `<style scoped>`、JSX `style={{}}` 与 `.css`），并即时触发 Vite / Next / Vue 原生 HMR 与跨端 WebSocket 实时同步！

---

## 快速上手

### 第 1 步：开发阶段代码接入（生产环境 0 字节）

安装开发依赖：

```sh
npm i -D uitune
```

#### 方式 A：Vite / Tauri + Vite / Electron-Vite 项目（React / Vue / Svelte / Astro）

在 `vite.config.ts` 中加入 `uitune()`（或执行 `npx uitune init --write` 自动写入）：

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [react(), uitune()]
})
```

> `uitune/vite` 直接挂载在 Vite 自身的开发中间件与同源端口上，**无需额外打开代理端口**；开启 `vite --host` 时，手机连同一 Wi-Fi 打开 Vite 局域网地址即可原生双向实时同步！

在多包仓库中，如果 Vite 应用与共享组件目录同级，可用 `uitune({ sourceRoot: '..' })` 将可编辑范围扩展到父目录。请只指定必要且可信的目录。默认仅允许编辑应用目录。

SvelteKit 同源 iframe 中的示例也支持 Alt/Option + 点击选取。修改共享组件会影响所有实例。调整相邻的静态值时，工具会保留 `v-bind()` 和 Svelte 插值等运行时绑定。

#### 方式 B：Next.js / Webpack / Rspack / 自定义客户端工程（`uitune/client`）

1. 在应用入口文件（如 `app/layout.tsx` 或 `src/main.tsx`）中加入开发态导入（内置 SSR 与 `production` 环境自动静默保护）：

```ts
if (process.env.NODE_ENV === 'development') {
  import('uitune/client')
}
```

2. 在 `package.json` 的 `dev` 脚本中串联 `uitune dev` 实时同步守护进程：

```json
{
  "scripts": {
    "dev": "uitune dev -- next dev"
  }
}
```

*（无打包器的原生 WebView / HTML 开发环境，也可仅在开发态引入 `<script src="http://127.0.0.1:5390/__uitune.js"></script>` 并运行 `npx uitune dev`。）*

---

### 第 2 步：在开发环境下动态调参 & 实时同步

启动你的开发环境（`npm run dev` 或 `tauri dev`）：

- **点选与滑动调参**：点击右下角胶囊的 **点选调参**（或按住 `Alt + 左键点击` 页面元素），高亮实时 Padding / Margin 盒模型导引带；按住标签（`↔`）像 Figma / SwiftUI Preview 一样左右拖动修改数值。
- **源码实时同步（Live Sync）**：调参过程中 60fps 实时预览，**松手即自动计算 1 行最小源码 Diff 落盘并触发 HMR 热更新**，刷新不丢、无冗余代码污染。
- **一键 HMR 还原（`↺`）**：随时点击面板右上角 `↺` 将元素连同磁盘源码一键热更还原回初始状态；如需攒批提交，也可点击顶部 **`实时同步`** 胶囊临时切换为手动模式。

---

### 跨端实时同步（桌面客户端与手机真机）

- **手机真机局域网 60 帧联调**：启动 `vite --host`（或 `uitune dev --host -- next dev -H 0.0.0.0`），用 iPhone / Android 扫描终端二维码（或访问局域网开发地址），通过手机端自适应触控底部面板点选微调，本地源码与多端屏幕实时热更同步！
- **无边框 Tauri / Electron 客户端**：无需在狭窄窗口里硬塞 DevTools，直接在客户端窗口内点选微调并实时热更回源码。

---

### 接入 Claude Code / Cursor MCP

遇到动态复杂条件类名或多实例共享组件重整时，让 AI 编程助手直接读取你刚刚在开发环境中选中的精确 `文件:行号`、终端尺寸与调好的视觉参数：

```json
{
  "mcpServers": {
    "uitune": {
      "command": "npx",
      "args": ["uitune", "--mcp"]
    }
  }
}
```

内置 `get_selected_element`、`get_visual_handoff_prompt` 与 `inspect_project_ui_stack`，纯 Node 原生实现，0 外部依赖。

---

## 技术栈支持

| 目标终端 / 技术栈 | 开发态接入方式 | 源码实时同步机制 |
| :--- | :--- | :--- |
| **Vite（React / Vue / Svelte / Astro）** | `import uitune from 'uitune/vite'` | 同源开发中间件 + Source Map 精准 `文件:行号` 锚点 + 原生 HMR |
| **Next.js / Webpack / Rspack** | `import('uitune/client')` + `uitune dev` | React 19 `_debugStack` / React 18 `_debugSource` / Vue SFC + 实时落盘 |
| **Tailwind CSS（v3 & v4）** | 自动识别生效 | 原地替换冲突原子类（含 `cn` / `clsx` / `twMerge` 内静态基类字符串） |
| **Vue 3 / Nuxt 与 Scoped CSS** | `uitune/vite` 或 `uitune/client` | 原地更新 `<style scoped>` 声明、`.css` 规则或 Tailwind 类名 |
| **Tauri / Electron / 手机真机** | `uitune/vite` 或 `uitune/client` | 窗口内悬浮面板 / 手机自适应底部抽屉 + 实时写回源码触发热更新 |

---

## 本地开发与测试

```sh
git clone https://github.com/Jasper-Jiang01/uitune.git
cd uitune
npm ci
npm run build
CHROME_CHANNEL=chrome npm test
```

## 开源协议

基于宽松的 [MIT License](LICENSE) 开源 © Jasper Jiang and uitune contributors。
