<div align="center">
  <img src="public/uitune.svg" width="52" alt="uitune">
  <h1>uitune</h1>
  <p><strong>一行命令，在网页、桌面客户端（Tauri / Electron）与手机真机上点选元素、滑动调参，原地写回 1 行最小源码 Diff。</strong></p>
  <p>别再为了挪 4px 间距跟 AI 来回拉扯 5 轮了。直接在正在运行的 <strong>localhost 网页</strong>、<strong>无边框桌面客户端</strong> 或 <strong>iPhone / Android 真机</strong> 上点选元素，60 帧实时微调样式并精准写回源码。</p>
  <p>
    <a href="https://jasper-jiang01.github.io/uitune/?lang=zh"><strong>⚡ 在线实操交互 Demo</strong></a> ·
    <a href="#30-秒快速上手">快速上手</a> ·
    <a href="#3-桌面客户端tauri--electron与任意-webview">桌面客户端接入</a> ·
    <a href="#4-手机真机扫码与电脑双屏-60-帧遥控">手机真机联调</a> ·
    <a href="#5-接入-claude-code--cursor-mcp">MCP 服务</a> ·
    <a href="README.md">English</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License">
    <img src="https://img.shields.io/badge/runtime_deps-0-7c3aed.svg" alt="0 运行时依赖">
    <img src="https://img.shields.io/badge/package_size-%3C_50_KB-0f172a.svg" alt="包体积小于 50 KB">
  </p>
</div>

---

```sh
npx uitune
```

**0 运行时外部依赖 · 压缩包仅 48 KB · 0.5 秒极速启动 · 100% 纯本地免登录。**

![按住 Alt+Click 点选元素显示盒模型色块、左右滑动标签丝滑调参并写回 1 行 Tailwind Diff](docs/uitune-hero.gif)

---

## 为什么做 `uitune`？

用 `Claude Code`、`Cursor`、`Codex` 写界面前 90% 极快，但**最后 10% 的多端视觉打磨**最折磨人：
- 为了改一个按钮呼吸感或圆角比例，用自然语言跟 AI 废话五轮；
- **Electron / Tauri 无边框客户端**开 DevTools 挤占窗口，试好的 CSS 一刷新全丢；
- **手机真机 iOS Safari / WebView** 样式错位，插线远程调试繁琐，更没法直接改回源码。

`uitune` 把一套轻若无物的 **Shadow DOM 直觉调参探针 + 跨端 WebSocket 同步中枢** 直接塞进你的每一个终端屏幕：

- **🎛 Figma 级左右滑动调参（Scrubbing）+ 盒模型可视化**：点中任意元素即刻高亮 **Padding（薄荷绿）** 与 **Margin（暖橙色）** 间距带；鼠标按住 `Padding ↔`、`Radius ↔`、`Font Size ↔` 标签左右拖动即可丝滑改值，或一键点选常用 Tailwind 预设档位，同时支持 `Inspect` 检视完整计算属性与文案。
- **📱 网页 + 桌面客户端（Tauri / Electron）+ 手机真机全端通吃**：运行 `npx uitune --host --remote` 即可在终端生成局域网二维码——**手指在手机真机上点选哪个按钮，电脑遥控面板同步锁定该组件；电脑上滑动调参，手里的真机屏幕 60 帧实时变形！**
- **🎯 100% 精准行号与 1 行最小源码 Diff**：完整适配 **React 19 `_debugStack`**、Vue 3 SFC 与 `uitune/vite` 编译期源码行号锚点（哪怕同一页有两个类名完全相同的按钮也能精准改对点击的那一个）；内置原生 TCP WebSocket 隧道透传 Vite / Next.js 热更新（HMR），一点即落盘生效。
- **🤖 内置零依赖 MCP 直连 Cursor / Claude Code**：遇到复杂动态条件类名或多实例模板，通过 `npx uitune --mcp`（或一键复制）把精确 `文件:行号`、终端设备尺寸与调好的视觉参数直接喂给 AI。

![跨端远程遥控控制台：支持手机扫码配对、Tauri/Electron 一行脚本接入与实时源码预览](docs/uitune-remote.png)

---

## 30 秒快速上手

### 1. 零配置命令行（支持任意 React / Next.js / Vue / Nuxt / Vite / HTML 项目）

先启动你的项目开发服务器（纯静态 HTML 文件夹甚至无需启动服务器），在项目根目录执行：

```sh
npx uitune
```

想开启**手机真机局域网扫码 + 电脑端跨屏遥控面板**：

```sh
npx uitune --host --remote
```

### 2. Vite 插件（通吃 Vite 网页、Tauri + Vite 与 Electron-Vite）

在 `vite.config.ts` 加入两行（`apply: 'serve'` 仅开发环境生效，**生产打包 0 字节侵入**，且自动为标签注入精确 `文件:行号` 坐标）：

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [react(), uitune()]
})
```

### 3. 桌面客户端（Tauri / Electron）与任意 WebView

非 Vite 架构的客户端只需在项目目录跑起 `npx uitune`，然后在开发态 HTML 中塞入一行脚本：

```html
<script src="http://127.0.0.1:5390/__uitune.js"></script>
```

无需打开笨重的 DevTools，直接在无边框客户端窗口内 `Alt + Click` 点选调参，或在电脑浏览器打开遥控台跨窗精调并写回源码。

### 4. 手机真机扫码与电脑双屏 60 帧遥控

1. 终端运行 `npx uitune --host --remote`。
2. 用 iPhone / Android 相机扫描终端打印的二维码打开页面。
3. 既可以用手机底部自动适配的**触控抽屉（Bottom Sheet）**微调，也可以在电脑遥控台点 **Arm Pick on Devices** → 手指在真机点一下目标元素 → 在电脑上丝滑滑动参数实时看真机变形 → 点 **Apply Minimal Diff** 一键写回磁盘。

### 5. 接入 Claude Code / Cursor MCP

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

提供 `get_selected_element`、`get_visual_handoff_prompt` 与 `inspect_project_ui_stack`，纯 Node 原生实现，0 外部依赖。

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
