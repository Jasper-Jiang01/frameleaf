<div align="center">
  <img src="public/uitune.svg" width="52" alt="">
  <h1>uitune</h1>
  <p><strong>Tune a running app visually and write the changes back to source.</strong></p>
  <p><a href="https://jasper-jiang01.github.io/uitune/">Interactive demo</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="docs/framework-smoke-tests.md">Upstream tests</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

You want a softer corner on one card. Will changing it affect the entire grid? Pick the card in your running app, inspect the rule and its reach, then drag the radius label. uitune writes the edit into your project and checks the result after hot reload. Your team can review the change in Git.

uitune is a development tool with zero runtime dependencies. The Vite plugin runs only on the dev server and adds nothing to production builds. The [interactive demo](https://jasper-jiang01.github.io/uitune/) uses an in-memory example. Connect a local project to edit real files.

![Pick a page element, scrub a property and inspect the source change](docs/uitune-hero.gif)

## What v1.1.0 tells you

| Question | Where to look |
| --- | --- |
| What sets this value? | Click the badge beside a property. Inspect inline styles, matching selectors, values, variable references and active media conditions. A unique CSS, Vue or Svelte declaration can include a file and line. ✓ marks the inferred winning declaration and ≈ a candidate. |
| What else might change? | **Same source** counts mounted instances of the same source location. **Rule matches** counts elements matching the selector, including those with overrides. Adding a missing property can also show a possible shared destination. |
| Did the page update? | **Saved, verifying** means the file was written. uitune removes its preview, then checks the selected element's computed values and text. **Verified** requires two consecutive matches. |

For example, picking a card title on the IT-Tools home page revealed **86 instances** of the same template. Editing that template can change the entire list. To target one item, give it a separate class or component variant first.

Counts are estimates within the selected document. Same-origin frames have independent counts. Other routes, unmounted components and cross-origin pages are outside this view. Complex cascades, generated utilities and inaccessible stylesheets can limit attribution. A variable badge shows the reference without resolving its entire definition chain.

## Connect your app

Use `npm i -D uitune` for the published package. To test **v1.1.0 from this checkout**, run `npm ci` and `npm pack` here, then `npm i -D /path/to/uitune-1.1.0.tgz` in the target project.

### Vite

Add `uitune()` to your existing plugins. This example uses React. Keep your framework plugin for Vue or Svelte.

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import uitune from 'uitune/vite'

export default defineConfig({
  plugins: [uitune(), react()]
})
```

1. Start `npm run dev` and open your usual development URL. Click **Pick** or Alt/Option-click an element.
2. Check the source badge. Drag labels for radius, spacing or typography, or type a value, color or static text.
3. **Live Sync** is on by default. Pausing or releasing a drag triggers a targeted edit to supported static CSS, Vue scoped styles, inline styles or Tailwind utilities. Toggle it off or set `uitune({ autoSync: false })` to review a draft before **Confirm & Sync**.
4. Check the verification result and `git diff`. Use reset to undo edits for this selection. If the source has changed and reset reports a conflict, review the local changes first.

The editable directory defaults to the Vite app root. For sibling packages, `uitune({ sourceRoot: '..' })` expands write access to the parent. Choose the smallest trusted directory that contains the sources you need.

### When an edit needs attention

- **Saved, not verified** means the page did not confirm the change within about 2.2 seconds. The file may already contain the edit. Check expected and actual values, HMR, media conditions and CSS precedence. Click **Confirm & Sync** to recheck, or reset.
- **Write rejected** means uitune could not identify a safe static edit. Vue `v-bind()`, Svelte interpolation and JSX spreads may need a change in component logic. Reset clears any temporary preview.

## More environments

- **Next.js, Webpack and Rspack** can load `uitune/client` from a development client entry and run the bridge alongside the app, for example `npx uitune dev -- next dev`. Source locations depend on the framework's development metadata.
- **Tauri and Electron** can use the Vite plugin or client entry in the renderer. For a phone on trusted Wi-Fi, run `vite --host` and open the LAN URL. The bridge can write local files. Keep it off public networks.

```ts
if (process.env.NODE_ENV === 'development') {
  import('uitune/client')
}
```

## Hand off a selection via MCP

Add this stdio server to your MCP client. Use `get_selected_element` to read the selection, `get_visual_handoff_prompt` for a handoff and `inspect_project_ui_stack` to inspect the project.

```json
{
  "mcpServers": {
    "uitune": { "command": "npx", "args": ["uitune", "--mcp"] }
  }
}
```

## Develop and test

```sh
git clone https://github.com/Jasper-Jiang01/uitune.git
cd uitune
npm ci
npm run build
CHROME_CHANNEL=chrome npm test
```

The packaged v1.1.0 plugin was exercised in Excalidraw, IT-Tools and Flowbite Svelte with six edits and resets plus four protected writes. See [revisions, routes and reproduction steps](docs/framework-smoke-tests.md).

[MIT](LICENSE) © Jasper Jiang and uitune contributors.
