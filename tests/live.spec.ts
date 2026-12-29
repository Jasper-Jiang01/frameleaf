import { test, expect, type Page } from '@playwright/test'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import vue from '@vitejs/plugin-vue'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import uitune from '../scripts/vite-plugin.mjs'

async function liveApp(
  page: Page,
  files: Record<string, string>,
  run: (read: (name: string) => Promise<string>) => Promise<void>,
  hmr = true
) {
  const root = await mkdtemp(resolve('.uitune-test-'))
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [files['App.vue'] ? vue() : react(), uitune({ silent: true })],
    // Use Vite's fs.watch backend on macOS too, so Linux event coalescing is exercised.
    server: { host: '127.0.0.1', port: 0, hmr, watch: { useFsEvents: false, usePolling: false } }
  })
  try {
    await writeFile(
      join(root, 'index.html'),
      '<!doctype html><div id="app"></div><script type="module" src="/main.jsx"></script>'
    )
    for (const [name, body] of Object.entries(files)) await writeFile(join(root, name), body)
    await server.listen()
    await page.goto(server.resolvedUrls!.local[0])
    await page.locator('#__uitune_hud_host .ut-brand').waitFor()
    await run((name) => readFile(join(root, name), 'utf8'))
    expect(errors).toEqual([])
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
}
function hud(page: Page) {
  const host = page.locator('#__uitune_hud_host')
  const radius = host.locator('input[data-prop="border-radius"]')
  return {
    radius,
    pick: async (selector: string) => {
      await page.locator(selector).click({ modifiers: ['Alt'] })
      await radius.waitFor()
    },
    reset: () => host.locator('#utResetBtn').click(),
    text: host.locator('.prose-inp'),
    async settled(selector: string, px: string) {
      const node = page.locator(selector)
      await expect
        .poll(() =>
          node.evaluate((el) => el.getAttributeNames().some((k) => k.startsWith('data-uitune-ut_')))
        )
        .toBe(false)
      await expect(node).toHaveCSS('border-radius', px)
    }
  }
}

test('React Fast Refresh keeps the selected sibling, inline style and latest delayed input in sync', async ({
  page
}) => {
  const cancel = '<button style={{borderRadius:"7px"}}>Cancel</button>'
  const original = [
    'export default function App(){return <section>',
    '<button>Save</button>' + cancel,
    '<div style={{borderRadius:"4px", color:"blue", }}>Shape</div>',
    '<p className="notice">Message</p></section>}'
  ].join('\n')
  await liveApp(
    page,
    {
      'main.jsx':
        'import {createRoot} from "react-dom/client"; import App from "./App.jsx"; import "./app.css"; createRoot(document.getElementById("app")).render(<App/>)',
      'App.jsx': original,
      'app.css': '.notice { border-radius: 4px; }'
    },
    async (read) => {
      const h = hud(page)
      const save = 'section > button:first-child'
      await h.pick(save)
      await h.radius.fill('18')
      await expect.poll(() => read('App.jsx')).toContain('18px')
      await h.settled(save, '18px')
      expect(await read('App.jsx')).toContain(cancel)
      await expect(page.locator('section > button:last-of-type')).toHaveCSS('border-radius', '7px')
      await h.text.fill('Save {draft')
      await expect.poll(() => read('App.jsx')).toContain('Save &#123;draft')
      await h.pick('section > div')
      await h.radius.fill('28')
      await expect.poll(() => read('App.jsx')).toContain('28px')
      await h.settled('section > div', '28px')
      await h.pick('.notice')
      const sent: string[] = []
      await page.route('**/quick-patch', async (route) => {
        sent.push(route.request().postDataJSON().tweaks[0].after)
        if (sent.length === 1) await new Promise((r) => setTimeout(r, 500))
        await route.continue()
      })
      const first = page.waitForRequest('**/quick-patch')
      await h.radius.fill('13')
      await first
      await h.radius.fill('34')
      await expect.poll(() => read('app.css')).toBe('.notice { border-radius: 34px; }')
      await h.settled('.notice', '34px')
      expect(sent).toEqual(['13px', '34px'])
      await page.reload()
      await expect(page.locator(save)).toHaveText('Save {draft')
      await expect(page.locator(save)).toHaveCSS('border-radius', '18px')
      await expect(page.locator('section > div')).toHaveCSS('border-radius', '28px')
      await expect(page.locator('.notice')).toHaveCSS('border-radius', '34px')
    }
  )
})

test('Vue SFC resets combined edits, repeats inline writes and isolates the active media rule', async ({
  page
}) => {
  const source = [
    '<template>',
    '<button class="cta">Save</button>',
    '<button>Plain</button>',
    '<p class="note">Message</p>',
    '</template>',
    '<style scoped>.cta{border-radius:4px}</style>'
  ].join('\n')
  const css =
    '.note{border-radius:12px}\n@media (max-width: 800px){.note{border-radius:4px !important;}}'
  const unused = '.note{border-radius:4px !important;}'
  await liveApp(
    page,
    {
      'main.jsx':
        'import {createApp} from "vue"; import App from "./App.vue"; import "./app.css"; createApp(App).mount("#app")',
      'App.vue': source,
      'app.css': css,
      'unused.css': unused
    },
    async (read) => {
      const h = hud(page)
      await h.pick('.cta')
      await h.text.fill('Done')
      await h.radius.fill('18')
      await expect
        .poll(() => read('App.vue'))
        .toBe(source.replace('Save', 'Done').replace('4px', '18px'))
      await h.settled('.cta', '18px')
      await expect(page.locator('.cta')).toHaveText('Done')
      await h.reset()
      await expect.poll(() => read('App.vue')).toBe(source)
      await expect(page.locator('.cta')).toHaveText('Save')
      await expect(page.locator('.cta')).toHaveCSS('border-radius', '4px')
      const plain = '#app > button:nth-child(2)'
      await h.pick(plain)
      for (const n of ['18', '24']) {
        await h.radius.fill(n)
        await expect.poll(() => read('App.vue')).toContain('border-radius: ' + n + 'px')
        await h.settled(plain, n + 'px')
      }
      await h.reset()
      await expect.poll(() => read('App.vue')).toBe(source)
      await page.setViewportSize({ width: 760, height: 900 })
      await expect(page.locator('.note')).toHaveCSS('border-radius', '4px')
      await h.pick('.note')
      await h.radius.fill('18')
      await expect.poll(() => read('app.css')).toBe(css.replace('4px', '18px'))
      await h.settled('.note', '18px')
      expect(await read('unused.css')).toBe(unused)
      await page.setViewportSize({ width: 1280, height: 900 })
      await expect(page.locator('.note')).toHaveCSS('border-radius', '12px')
      await h.reset()
      await expect.poll(() => read('app.css')).toBe(css)
    }
  )
})

test('Same-origin component preview frames support picking, live preview and reset', async ({
  page
}) => {
  const original = 'export default function App(){return <button>Save</button>}'
  await liveApp(
    page,
    {
      'main.jsx':
        'import {createRoot} from "react-dom/client"; import App from "./App.jsx";const frame=document.createElement("iframe");document.body.append(frame);createRoot(frame.contentDocument.body).render(<App/>)',
      'App.jsx': original
    },
    async (read) => {
      const frame = page.frameLocator('iframe')
      const button = frame.locator('button')
      const h = hud(page)
      const before = await button.evaluate((el) => getComputedStyle(el).borderRadius)
      await button.click({ modifiers: ['Alt'] })
      await h.radius.fill('21')
      await expect(button).toHaveCSS('border-radius', '21px')
      await expect.poll(() => read('App.jsx')).toContain('21px')
      await expect
        .poll(() =>
          button.evaluate((el) =>
            el.getAttributeNames().some((k) => k.startsWith('data-uitune-ut_'))
          )
        )
        .toBe(false)
      await expect(button).toHaveCSS('border-radius', '21px')
      await h.reset()
      await expect.poll(() => read('App.jsx')).toBe(original)
      await expect(button).toHaveCSS('border-radius', before)
    }
  )
})

test('Trace distinguishes shared templates, active selectors and variables before a verified edit', async ({
  page
}) => {
  const css = [
    ':root{--brand:#245abc}',
    '.card {border-radius:4px; color:var(--brand)}',
    '.group .card {',
    '  border-radius:4px;',
    '}',
    '@media(max-width:420px){.card{border-radius:6px!important}}'
  ].join('\n')
  await liveApp(
    page,
    {
      'main.jsx':
        'import {createRoot} from "react-dom/client";import App from "./App.jsx";import "./theme.css";createRoot(document.getElementById("app")).render(<App/>)',
      'App.jsx':
        'function Item(){return <button className="card">Edit</button>}\nexport default function App(){return <><section className="group"><Item/><Item/></section><button className="card">Other</button></>}',
      'theme.css': css
    },
    async (read) => {
      const h = hud(page)
      const panel = page.locator('#__uitune_hud_host')
      const impact = panel.locator('#utImpact')
      const sources = panel.locator('#utSources')
      await h.pick('.group button:first-child')
      await expect(impact).toContainText('Same source 2')
      await expect(impact).toContainText('Rule matches 2')
      await expect(impact).toContainText('Shared')
      await panel.locator('[data-origin="gap"]').click()
      await expect(impact).toContainText('Possible rule matches 3')
      await expect(sources).toContainText('Possible insertion into .card')
      await panel.locator('[data-origin="color"]').click()
      await expect(sources).toContainText('var(--brand)')
      await expect(impact).toContainText('Rule matches 3')
      await panel.locator('[data-origin="border-radius"]').click()
      await expect(sources).toContainText('✓ theme.css:4')
      await expect(sources).not.toContainText('420px')
      await page.setViewportSize({ width: 405, height: 810 })
      await expect(sources).toContainText('420px')
      await expect(impact).toContainText('Rule matches 3')
      await page.setViewportSize({ width: 1200, height: 810 })
      await expect(sources).not.toContainText('420px')
      await h.radius.fill('16')
      await expect(panel.locator('#utStatus')).toHaveAttribute('data-state', 'synced')
      await expect(page.locator('.group button').last()).toHaveCSS('border-radius', '16px')
      await expect(page.locator('#app > button')).toHaveCSS('border-radius', '4px')
      expect(await read('theme.css')).toBe(
        css.replace('  border-radius:4px;', '  border-radius:16px;')
      )
      await h.reset()
      await expect.poll(() => read('theme.css')).toBe(css)
    }
  )
})

test('A real disk save without HMR cannot pass verification via the temporary preview', async ({
  page
}) => {
  const source =
    'export default function App(){return <button style={{borderRadius:4}}>Save</button>}'
  await liveApp(
    page,
    {
      'main.jsx':
        'import {createRoot} from "react-dom/client";import App from "./App.jsx";createRoot(document.getElementById("app")).render(<App/>)',
      'App.jsx': source
    },
    async (read) => {
      const h = hud(page)
      const panel = page.locator('#__uitune_hud_host')
      const status = panel.locator('#utStatus')
      await h.pick('#app button')
      await expect(panel.locator('[data-origin="border-radius"]')).toHaveText('Inline')
      await h.text.fill('Done')
      await h.radius.fill('18')
      await expect(page.locator('#app button')).toHaveCSS('border-radius', '18px')
      await expect(status).toHaveAttribute('data-state', 'checking')
      expect(await read('App.jsx')).toContain('18px')
      expect(await read('App.jsx')).toContain('Done')
      await expect(status).toHaveAttribute('data-state', 'unverified')
      await expect(status).toContainText('18px ≠ 4px')
      await expect(status).toContainText('Text mismatch')
      await expect(page.locator('#app button')).toHaveText('Save')
      await h.reset()
      await expect.poll(() => read('App.jsx')).toBe(source)
    },
    false
  )
})

test('An overriding rule cannot falsely verify a saved inline style and retry does not write twice', async ({
  page
}) => {
  const source =
    'export default function App(){return <button id="save" style={{borderRadius:4}}>Save</button>}'
  await liveApp(
    page,
    {
      'main.jsx':
        'import {createRoot} from "react-dom/client";import App from "./App.jsx";import "./theme.css";createRoot(document.getElementById("app")).render(<App/>)',
      'App.jsx': source,
      'theme.css': '#app #save {border-radius:8px!important}'
    },
    async (read) => {
      const h = hud(page)
      const panel = page.locator('#__uitune_hud_host')
      const status = panel.locator('#utStatus')
      let writes = 0
      page.on('request', (r) => {
        if (r.url().endsWith('/quick-patch')) writes++
      })
      await h.pick('#save')
      await h.radius.fill('24')
      await expect(status).toHaveAttribute('data-state', 'unverified')
      await expect(status).toContainText('24px ≠ 8px')
      expect(await read('App.jsx')).toContain('24px')
      await page.locator('style[data-vite-dev-id$="theme.css"]').evaluate((el) => {
        ;(el as HTMLStyleElement).disabled = true
      })
      await panel.locator('#utApplyBtn').click()
      await expect(status).toHaveAttribute('data-state', 'synced')
      expect(writes).toBe(1)
      await h.reset()
      await expect.poll(() => read('App.jsx')).toBe(source)
    }
  )
})

// Scope tests use the same elements so a shared selector or a wrong template
// cannot pass by updating the selected button alone.
const scopeApp = {
  'main.jsx':
    'import {createRoot} from "react-dom/client";import App from "./App.jsx";import "./theme.css";createRoot(document.getElementById("app")).render(<App/>)',
  'App.jsx': [
    'function Item({name}){return <button className="pill" data-id={name}>{name}</button>}',
    'export default function App(){return <><Item name="a"/><Item name="b"/><button className="pill">Other</button><i>Accent</i></>}'
  ].join('\n'),
  'theme.css':
    ':root{--corner:4px;--Corner:9px}\n.pill {border-radius:var(--corner)}\ni {border-radius:var(--corner)}\n'
}
for (const scope of ['instance', 'component', 'global']) {
  test('Scoped save, verification and exact undo for ' + scope, async ({ page }) => {
    await liveApp(page, scopeApp, async (read) => {
      const panel = page.locator('#__uitune_hud_host')
      const h = hud(page)
      const sizes = () =>
        page
          .locator('#app > *')
          .evaluateAll((list) => list.map((el) => getComputedStyle(el).borderRadius))
      await h.pick('[data-id="b"]')
      await panel.locator('[data-scope="' + scope + '"]').click()
      const hint = panel.locator('#utScopeHint')
      await expect(hint).toContainText(
        scope === 'instance' ? 'data-id="b"' : scope === 'component' ? 'App.jsx:1' : '--corner'
      )
      await h.radius.fill('22')
      if (scope === 'global') {
        await h.radius.press('Enter')
        await page.waitForTimeout(450)
        expect(await read('theme.css')).toBe(scopeApp['theme.css'])
        expect(await sizes()).toEqual(['4px', '22px', '4px', '4px'])
        await panel.locator('#utApplyBtn').click()
      }
      await expect(panel.locator('#utStatus')).toHaveAttribute('data-state', 'synced')
      expect(await sizes()).toEqual(
        scope === 'global'
          ? Array(4).fill('22px')
          : [scope === 'component' ? '22px' : '4px', '22px', '4px', '4px']
      )
      if (scope === 'component') {
        expect(await read('App.jsx')).toContain('borderRadius')
        expect(await read('theme.css')).toBe(scopeApp['theme.css'])
      } else {
        expect(await read('App.jsx')).toBe(scopeApp['App.jsx'])
        if (scope === 'global')
          expect(await read('theme.css')).toBe(scopeApp['theme.css'].replace('4px', '22px'))
        else {
          await h.radius.fill('24')
          await expect(panel.locator('#utStatus')).toHaveAttribute('data-state', 'synced')
          expect(await sizes()).toEqual(['4px', '24px', '4px', '4px'])
          expect((await read('theme.css')).match(/uitune:instance/g)).toHaveLength(1)
        }
      }
      await h.reset()
      await expect.poll(() => read('theme.css')).toBe(scopeApp['theme.css'])
      await expect.poll(() => read('App.jsx')).toBe(scopeApp['App.jsx'])
      await expect.poll(sizes).toEqual(Array(4).fill('4px'))
    })
  })
}

test('Ambiguous and stale edit targets cannot silently fall back to shared writes', async ({
  page
}) => {
  const css = scopeApp['theme.css'] + ':root {--corner:4px}'
  await liveApp(page, { ...scopeApp, 'theme.css': css }, async (read) => {
    const h = hud(page),
      panel = page.locator('#__uitune_hud_host')
    await h.pick('#app > button:last-of-type')
    await panel.locator('[data-scope="instance"]').click()
    await expect(panel.locator('#utScopeHint')).toContainText('unique')
    await h.radius.fill('31')
    await panel.locator('#utApplyBtn').click()
    await panel.locator('[data-scope="global"]').click()
    await expect(panel.locator('#utScopeHint')).toContainText('direct global variable')
    await h.radius.fill('32')
    await panel.locator('#utApplyBtn').click()
    await h.pick('[data-id="a"]')
    await panel.locator('[data-scope="instance"]').click()
    await h.radius.fill('33')
    await page.locator('[data-id="b"]').evaluate((el) => el.setAttribute('data-id', 'a'))
    await expect(panel.locator('#utStatus')).toHaveAttribute('data-state', 'rejected')
    expect(await read('App.jsx')).toBe(scopeApp['App.jsx'])
    expect(await read('theme.css')).toBe(css)
  })
})

test('An identical Vite sheet in a blank frame follows real HMR and reset, preserving other frames', async ({
  page
}) => {
  const main =
    'import {createRoot} from "react-dom/client";import App from "./App.jsx";import "./theme.css";for(let i=0;i<2;i++){const frame=document.createElement("iframe");document.body.append(frame);const sheet=document.querySelector("style[data-vite-dev-id]").cloneNode(true);if(i)sheet.textContent+="\\ni{font-size:15px}";frame.contentDocument.head.append(sheet);createRoot(frame.contentDocument.body).render(<App/>)}'
  await liveApp(page, { ...scopeApp, 'main.jsx': main }, async (read) => {
    const panel = page.locator('#__uitune_hud_host')
    const first = page.frameLocator('iframe').first().locator('[data-id="a"]')
    const other = page.frameLocator('iframe').last().locator('[data-id="a"]')
    await first.click({ modifiers: ['Alt'] })
    await panel.locator('[data-scope="global"]').click()
    await hud(page).radius.fill('13')
    await panel.locator('#utApplyBtn').click()
    await expect(panel.locator('#utStatus')).toHaveAttribute('data-state', 'synced')
    await expect(first).toHaveCSS('border-radius', '13px')
    await expect(other).toHaveCSS('border-radius', '4px')
    await hud(page).reset()
    await expect.poll(() => read('theme.css')).toBe(scopeApp['theme.css'])
    await expect(first).toHaveCSS('border-radius', '4px')
  })
})

test('Unsafe scopes, unsupported selectors and unconfirmed or stale tokens fail without writes', async ({
  page
}) => {
  await liveApp(page, scopeApp, async (read) => {
    const statuses = await page.locator('[data-id="a"]').evaluate(async (el) => {
      const bridge = (window as any).__UITUNE__
      const [sourceFile, line, col] = el.getAttribute('data-uitune-src')!.split(':')
      const element = {
        sourceFile,
        sourceExact: true,
        sourceLine: +line,
        sourceCol: +col,
        tag: 'button'
      }
      const token = { name: '--corner', value: '4px', path: 'theme.css', prop: 'border-radius' }
      const statuses = []
      for (const [scope, target] of [
        ['global', token],
        ['global', { ...token, value: '8px', confirmed: true }],
        ['global', { ...token, name: '--CORNER', confirmed: true }],
        ['instance', { path: 'theme.css', count: 1, selector: '.pill' }],
        ['instance', { path: 'theme.css', count: 2, selector: '#a' }],
        ['instance', { path: 'theme.css', count: 1, selector: '#a, .pill' }],
        ['unknown', {}]
      ]) {
        const res = await fetch(bridge.bridgeUrl + '/quick-patch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': bridge.token },
          body: JSON.stringify({
            scope,
            target,
            element,
            tweaks: [{ prop: 'border-radius', before: '4px', after: '31px' }]
          })
        })
        statuses.push(res.status)
      }
      return statuses
    })
    expect(statuses).toEqual(Array(7).fill(422))
    expect(await read('theme.css')).toBe(scopeApp['theme.css'])
    expect(await read('App.jsx')).toBe(scopeApp['App.jsx'])
  })
})
