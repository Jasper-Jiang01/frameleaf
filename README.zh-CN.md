<div align="center">
  <img src="public/uitune.svg" width="52" alt="">
  <h1>uitune</h1>
  <p><strong>直接在运行中的应用里调样式，把改动写回项目源码。</strong></p>
  <p><a href="https://jasper-jiang01.github.io/uitune/">交互演示</a> · <a href="README.md">English</a> · <a href="docs/framework-smoke-tests.md">真实项目测试</a> · <a href="CHANGELOG.md">更新记录</a></p>
</div>

想把一张卡片的圆角调大，还是统一整个列表？用 uitune 选中真实页面里的元素，决定改动范围，拖动数值就能预览。它把修改写回本地源码，通过项目自己的热更新确认页面效果。开发者可以照常用 Git 审查改动。

uitune 是开发环境中的可视化编辑工具。Vite 插件只在开发服务器运行，生产构建不包含面板，运行时依赖为零。[在线演示](https://jasper-jiang01.github.io/uitune/)使用内存示例，写入真实文件需要接入本地项目。

![选中页面元素，拖动属性并查看源码变化](docs/uitune-hero.gif)

## v1.2.0 先选修改范围，再调样式

在接入插件的本地应用里，按住 Alt / Option 点击一个元素。在“外观样式”下方选范围，然后修改属性。每次新选一个元素都会回到“自动”。在线演示只演示内存编辑。

| 想改哪里 | 选择 | 实际写入 |
| --- | --- | --- |
| 只改这一张卡片 | **当前实例** | 根据 ID、数据标识或链接及其下的元素生成独立 CSS 规则。Vue 写入当前组件的独立样式块，其他项目需要已加载的可写 CSS 文件。 |
| 每张卡片的同一处 | **整个组件** | 修改选中元素在模板中的静态样式，影响复用该位置的实例。其他组件即使使用相同类名也保留原样。 |
| 所有使用品牌色的地方 | **全局变量** | 选中直接使用 `var(--brand)` 的颜色等属性，核对变量名、原值、新值和文件，再点击“确认修改全局变量”。一次修改一个定义，保留引用。 |
| 延续原有写回方式 | **自动** | 按现有声明、工具类和模板位置寻找目标，可能修改共享样式。 |

在 IT-Tools 首页实测，同样选中第一个卡片标题，把圆角调到 19px。“当前实例”只改变 **1 / 86** 个标题，“整个组件”改变 **86 / 86** 个。两次重置后页面和源文件都恢复原样。

**写入边界**

- 当前实例只接受当前文档内恰好匹配一次的选择器，不按列表序号定位。可用的标识包括 `id`、`data-id`、`data-key`、`data-testid` 和站内路径链接。其他页面若复用相同标识和样式表，也可能命中该规则。
- 全局变量支持项目 CSS 中唯一、可直接定位的静态 `:root`、`html` 和 Tailwind `@theme` 定义。多重定义、动态表达式或间接引用可能被拒绝。预览只作用于选中元素，手动确认后才会影响共享该变量的页面。
- 显式范围需要精确的源码位置。找不到可靠目标时会提示原因，不会自动扩大范围。实例与全局模式仅编辑样式。切换范围前请先同步或重置草稿。

## 怎么看懂面板

| 操作 | 从面板读到的信息 |
| --- | --- |
| 点击属性旁的来源标签 | 查看行内样式、匹配的选择器、声明值、变量和当前命中的媒体条件。能唯一定位的 CSS、Vue 或 Svelte 样式声明会显示文件和行号。✓ 表示推断生效的直接声明，≈ 表示候选。 |
| 修改之前看范围 | “同源元素”统计当前文档内来自同一源码位置的实例。“规则匹配”统计符合选择器的元素，包含可能被其他规则覆盖的元素。新增属性时，面板也会提示可能写入的共享规则。 |
| 写入后看状态 | “已写入，校验中”表示文件写入成功。面板移除临时预览后检查所选元素，连续两次读到目标计算样式或文案才显示“页面已生效”。 |

范围统计限于所选元素所在的文档，同源 iframe 单独计算。其他路由、未挂载的组件和跨域页面不在统计内。复杂级联、生成的工具类和不可读的样式表会限制定位精度。看到变量引用时，请检查原始表达式，面板不会自动追溯整条变量定义链。

## 接入项目

安装已发布版本可使用 `npm i -D uitune`。要试用仓库中的 **v1.2.0**，在这个仓库执行 `npm ci` 和 `npm pack`，再到目标项目执行 `npm i -D /path/to/uitune-1.2.0.tgz`。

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

- **已写入，页面未确认** 表示约 2.2 秒内（全局变量约 5 秒）未确认结果，文件中可能已存在这次修改。检查面板里的期望值与实际值、热更新连接、媒体条件和优先级。恢复后点击面板底部的同步按钮重新校验，也可以重置。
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

v1.2.0 的安装包已在 Excalidraw、IT-Tools 和 Flowbite Svelte 中验证写回、撤销、全局变量确认及动态属性保护。详见[测试版本、页面与复现步骤](docs/framework-smoke-tests.md)。

[MIT 许可](LICENSE) © Jasper Jiang 和 uitune 贡献者。
