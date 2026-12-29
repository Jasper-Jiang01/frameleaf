<div align="center">
  <img src="public/uitune.svg" width="52" alt="">
  <h1>uitune</h1>
  <p><strong>在正在运行的应用里调样式，把改动写回项目源码。</strong></p>
  <p><a href="https://jasper-jiang01.github.io/uitune/">交互演示</a> · <a href="README.md">English</a> · <a href="docs/framework-smoke-tests.md">真实项目测试</a> · <a href="CHANGELOG.md">更新记录</a></p>
</div>

设计师想把一张卡片的圆角调大，开发者需要知道这个改动会不会影响整个列表。uitune 把这两个问题放到同一个页面里。你可以直接选中卡片、拖动数值，查看样式来源和共享范围，再用项目自己的热更新确认效果。开发者仍然可以在 Git 中查看和审查改动。

uitune 是开发环境中的可视化编辑工具。Vite 插件只在开发服务器运行，生产构建不包含面板，运行时依赖为零。[在线演示](https://jasper-jiang01.github.io/uitune/)使用内存示例，写入真实文件需要接入本地项目。

![选中页面元素，拖动属性并查看源码变化](docs/uitune-hero.gif)

## v1.1.0 可以帮你判断什么

| 操作 | 从面板读到的信息 |
| --- | --- |
| 点击属性旁的来源标签 | 查看行内样式、匹配的选择器、声明值、变量和当前命中的媒体条件。能唯一定位的 CSS、Vue 或 Svelte 样式声明会显示文件和行号。✓ 表示推断生效的直接声明，≈ 表示候选。 |
| 修改之前看范围 | “同源元素”统计当前文档内来自同一源码位置的实例。“规则匹配”统计符合选择器的元素，包含可能被其他规则覆盖的元素。新增属性时，面板也会提示可能写入的共享规则。 |
| 写入后看状态 | “已写入，校验中”表示文件写入成功。面板移除临时预览后检查所选元素，连续两次读到目标计算样式或文案才显示“页面已生效”。 |

例如，在 IT-Tools 首页，选中一个卡片标题能看到 **86 个同源元素**。调整模板可能改变整页标题。如果只想改一个实例，先在项目中给它单独的类或变体，再选中它编辑。

范围统计限于所选元素所在的文档，同源 iframe 单独计算。其他路由、未挂载的组件和跨域页面不在统计内。复杂级联、生成的工具类和不可读的样式表会限制定位精度。看到变量引用时，请检查原始表达式，面板不会自动追溯整条变量定义链。

## 接入项目

安装已发布版本可使用 `npm i -D uitune`。要试用仓库中的 **v1.1.0**，在这个仓库执行 `npm ci` 和 `npm pack`，再到目标项目执行 `npm i -D /path/to/uitune-1.1.0.tgz`。

### 使用 Vite

把 `uitune()` 加到已有的插件列表中。下面以 React 为例，Vue 和 Svelte 项目保留自己的框架插件。

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [uitune(), react()]
})
```

1. 运行 `npm run dev`，打开原来的开发地址。点击浮窗中的选取按钮，或按住 Alt / Option 点击元素。
2. 点击来源标签查看声明，拖动圆角、间距和字号等属性的名称，或输入颜色、数值及静态文案。
3. 默认开启实时同步。停止输入或松开拖动后，uitune 会尝试修改静态 CSS、Vue scoped 样式、行内样式或可定位的 Tailwind 工具类。可以关闭实时同步，或配置 `uitune({ autoSync: false })`，检查后再点击“确定同步”。
4. 查看校验结果和 `git diff`。需要撤销时，使用面板的重置按钮。若源文件已出现冲突，请先检查本地改动。

默认只允许编辑 Vite 应用根目录。共享组件位于同级目录时，可显式配置 `uitune({ sourceRoot: '..' })`。这会将可写范围扩展到父目录，请选择满足项目需要的最小目录。

### 同步没有生效时

- **已写入，页面未确认** 表示约 2.2 秒内未确认结果，文件中可能已存在这次修改。检查面板里的期望值与实际值、热更新连接、媒体条件和优先级。恢复后点击“确定同步”重新校验，也可以重置。
- **拒绝写入** 表示无法安全确定修改位置。例如 Vue 的 `v-bind()`、Svelte 插值或 JSX 展开属性可能需要直接修改组件逻辑。临时预览可以用重置清除。

## 其他开发环境

- **Next.js、Webpack、Rspack** 在客户端开发入口按条件加载 `uitune/client`，通过 CLI 同时启动本地服务，例如 `npx uitune dev -- next dev`。可用的源码位置取决于框架提供的开发信息。
- **Tauri / Electron** 在渲染进程使用 Vite 插件或开发入口。手机调试可在可信局域网使用 `vite --host`，再用手机打开开发地址。服务可以写入本地源码，请勿暴露到公网。

```ts
if (process.env.NODE_ENV === 'development') {
  import('uitune/client')
}
```

## 把选择交给编程助手

在支持 MCP 的客户端配置以下 stdio 服务。`get_selected_element` 返回选中元素，`get_visual_handoff_prompt` 整理交接信息，`inspect_project_ui_stack` 识别项目技术栈。

```json
{
  "mcpServers": {
    "uitune": { "command": "npx", "args": ["uitune", "--mcp"] }
  }
}
```

## 开发与验证

```sh
git clone https://github.com/Jasper-Jiang01/uitune.git
cd uitune
npm ci
npm run build
CHROME_CHANNEL=chrome npm test
```

v1.1.0 已用打包后的插件在 Excalidraw、IT-Tools 和 Flowbite Svelte 上验证 6 次修改及重置，并检查 4 次受保护的写入。详见[测试版本、页面与复现步骤](docs/framework-smoke-tests.md)。

[MIT 许可](LICENSE) © Jasper Jiang 和 uitune 贡献者。
