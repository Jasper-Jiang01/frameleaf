import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import ts from 'typescript'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { uitune as uituneVitePlugin } from '../scripts/vite-plugin.mjs'
import { encodeQrMatrix, renderQrSvg } from '../scripts/qr.mjs'

function waitBridgeReady(child: ReturnType<typeof spawn>) {
  return new Promise<{ url: string; token: string }>((ok, fail) => {
    let buf = ''
    const timer = setTimeout(() => fail(Error('uitune bridge startup timeout')), 8000)
    child.stdout!.on('data', (chunk) => {
      buf += String(chunk)
      const line = buf.split('\n')[0]
      if (line.includes('"ready":true')) {
        clearTimeout(timer)
        ok(JSON.parse(line))
      }
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      fail(Error('bridge exited early: ' + code))
    })
  })
}

test('Interactive Live Playground: 3-step dev workflow & real-time 1-line diff sync without manual Apply', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.locator('.flow-bar')).toContainText('STEP 1')
  const hud = page.locator('#__uitune_hud_host')
  await expect(hud.locator('#utPanel')).toHaveClass(/open/)
  // Live Sync is ON by default AND Confirm & Sync button is always visible
  await expect(hud.locator('#utHmrLabel')).toContainText('Live Sync')
  await expect(hud.locator('#utApplyBtn')).toBeVisible()

  // Typing a bare unitless number `32` into Font Size immediately previews `32px` in real time!
  const fontInp = hud.locator('input[data-prop="font-size"]')
  await fontInp.fill('32')
  await expect(page.locator('#demoCta')).toHaveCSS('font-size', '32px')
  await hud.locator('#utApplyBtn').click()
  await expect(fontInp).toHaveValue('32px')
  await expect(page.locator('#diffBody')).toContainText('text-[32px]')

  // Drag-scrub Padding label horizontally -> live diff console updates automatically in real time!
  const padLbl = hud.locator('.ut-field').filter({ hasText: 'Padding' }).locator('.ut-lbl')
  const box = (await padLbl.boundingBox())!
  await page.mouse.move(box.x + 15, box.y + 6)
  await page.mouse.down()
  await page.mouse.move(box.x + 39, box.y + 6, { steps: 4 })
  await page.mouse.up()

  // Click "Full" preset pill under Radius -> immediately updates DOM AND 1-line diff console!
  await hud.locator('.ut-chip', { hasText: 'Full' }).click()
  await expect(page.locator('#demoCta')).toHaveCSS('border-radius', '9999px')
  await expect(page.locator('#diffBody')).toContainText('rounded-full')

  // Switch to Inspect tab and verify source metadata
  await hud.locator('#utTabInspect').click()
  await expect(hud.locator('#utInspectBody')).toContainText('src/PricingCard.tsx:22')
  await hud.locator('#utTabTune').click()

  // Click Reset (↺) -> restores original font-size & border-radius and confirms status!
  await hud.locator('#utResetBtn').click()
  await expect(page.locator('#demoCta')).toHaveCSS('border-radius', '6px')
  await expect(page.locator('#demoCta')).not.toHaveCSS('font-size', '32px')
  await expect(hud.locator('#utStatus')).toContainText('Parameters reset')
})

test('Code-Integrated Vite Dev Workflow (`uitune/vite`): same-origin middleware, source stamping & automatic real-time disk sync', async ({
  page
}) => {
  const work = await mkdtemp(join(tmpdir(), 'uitune-vite-flow-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({ name: 'vite-dev-app', dependencies: { tailwindcss: '^4.0.0' } }),
    'utf8'
  )
  const fileSrc = [
    'export function TwinButtons() {',
    '  return (',
    '    <div>',
    '      <button id="btnA" className="px-4 py-2 rounded-md bg-slate-800 text-white">Save</button>',
    '      <button id="btnB" className="px-4 py-2 rounded-md bg-indigo-600 text-white">Save</button>',
    '    </div>',
    '  )',
    '}'
  ].join('\n')
  const filePath = join(work, 'src/TwinButtons.tsx')
  await writeFile(filePath, fileSrc, 'utf8')

  const plugin = uituneVitePlugin({ silent: true }) as any
  plugin.configResolved({ root: work })
  const transformed = plugin.transform(fileSrc, filePath)
  expect(transformed.code).toContain('data-uitune-src="src/TwinButtons.tsx:4:7"')
  expect(transformed.code).toContain('data-uitune-src="src/TwinButtons.tsx:5:7"')

  // Simulate Vite's dev HTTP server + connect middleware stack
  const middlewares: Array<(req: any, res: any, next: () => void) => void> = []
  const viteHttpServer = createServer(async (req, res) => {
    let idx = 0
    const next = async () => {
      const fn = middlewares[idx++]
      if (fn) {
        await fn(req, res, next)
        return
      }
      const rawHtml =
        '<!doctype html><html><head></head><body>' +
        '<button id="btnA" class="px-4 py-2 rounded-md" data-uitune-src="src/TwinButtons.tsx:4">Save</button>' +
        '<button id="btnB" class="px-4 py-2 rounded-md" data-uitune-src="src/TwinButtons.tsx:5">Save</button>' +
        '</body></html>'
      const injected = await plugin.transformIndexHtml(rawHtml)
      let out = injected.html
      for (const t of injected.tags || []) {
        if (t.children) out = out.replace('</head>', `<script>${t.children}</script></head>`)
        else if (t.attrs?.src)
          out = out.replace('</body>', `<script src="${t.attrs.src}" defer></script></body>`)
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(out)
    }
    await next()
  })

  plugin.configureServer({
    config: { server: { host: false, https: false } },
    middlewares: { use: (fn: any) => middlewares.push(fn) },
    httpServer: viteHttpServer
  })

  await new Promise<void>((ok) => viteHttpServer.listen(0, '127.0.0.1', () => ok()))
  const vitePort = (viteHttpServer.address() as { port: number }).port

  try {
    // Developer opens their real Vite dev URL directly (same-origin, no external proxy port!)
    await page.goto(`http://localhost:${vitePort}/`)
    const hud = page.locator('#__uitune_hud_host')
    await expect(hud.locator('.ut-brand')).toContainText('uitune')

    // Pick second identical button -> dynamically click "Full" radius -> auto-syncs to disk in real time!
    await page.locator('#btnB').click({ modifiers: ['Alt'] })
    await hud.locator('#utTabInspect').click()
    await expect(hud.locator('#utInspectBody')).toContainText('src/TwinButtons.tsx:5')
    await hud.locator('#utTabTune').click()
    await hud.locator('.ut-chip', { hasText: 'Full' }).click()

    await expect
      .poll(async () => {
        const lines = (await readFile(filePath, 'utf8')).split('\n')
        return `${lines[3]} || ${lines[4]}`
      })
      .toContain('rounded-full')

    const finalLines = (await readFile(filePath, 'utf8')).split('\n')
    expect(finalLines[3]).toContain('rounded-md') // Line 4 untouched!
    expect(finalLines[4]).toContain('rounded-full') // Line 5 auto-synced in real time!

    // Switch away to btnA and back to btnB (client-side state wiped), then click Reset (↺)
    await page.locator('#btnA').click({ modifiers: ['Alt'] })
    await page.locator('#btnB').click({ modifiers: ['Alt'] })
    await hud.locator('#utResetBtn').click()
    await expect.poll(async () => readFile(filePath, 'utf8')).toBe(fileSrc)
  } finally {
    viteHttpServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('Code-Integrated `uitune/client` SDK + React 19 _debugStack + cn() Real-Time Auto-Sync', async ({
  page
}) => {
  const work = await mkdtemp(join(tmpdir(), 'uitune-r19-client-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({ name: 'r19-app', dependencies: { react: '^19.1.0', tailwindcss: '^4.0.0' } }),
    'utf8'
  )
  const heroPath = join(work, 'src/Hero.tsx')
  await writeFile(
    heroPath,
    'export function Hero() {\n  const active = true\n  return <button className={cn("px-4 py-2 rounded-md", active && "bg-indigo-600")}>Get Started</button>\n}\n',
    'utf8'
  )
  const clientSdkCode = await readFile(resolve('scripts/client.mjs'), 'utf8')

  // Start `uitune` sync daemon (`uitune dev` mode — no proxy needed!)
  const child = spawn(process.execPath, [resolve('scripts/bridge.mjs'), work, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const info = await waitBridgeReady(child)
  const bridgePort = Number(new URL(info.url).port)

  // App's own Next.js / Webpack dev server with `uitune/client` integrated in code!
  const appDevServer = createServer((req, res) => {
    if (req.url === '/uitune-client.mjs') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' })
      res.end(clientSdkCode)
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      `<!doctype html><html><body>` +
        `<button id="heroBtn" class="px-4 py-2 rounded-md bg-indigo-600">Get Started</button>` +
        `<script type="module">import { initUitune } from '/uitune-client.mjs'; initUitune({ port: ${bridgePort} });</script>` +
        `</body></html>`
    )
  })
  await new Promise<void>((ok) => appDevServer.listen(0, '127.0.0.1', () => ok()))
  const appPort = (appDevServer.address() as { port: number }).port

  try {
    // Developer opens their real app port (`localhost:${appPort}`), NOT the bridge port!
    await page.goto(`http://localhost:${appPort}/`)
    const hud = page.locator('#__uitune_hud_host')
    await expect(hud.locator('.ut-brand')).toContainText('uitune')

    // Simulate React 19 `_debugStack`
    await page.evaluate((p) => {
      const btn = document.getElementById('heroBtn') as any
      btn.__reactFiber$r19 = {
        type: function Hero() {},
        _debugStack: {
          stack: `Error: react-stack-top-frame\n    at Hero (http://localhost:${p}/src/Hero.tsx?t=99:3:10)`
        },
        return: null
      }
    }, appPort)

    await page.locator('#heroBtn').click({ modifiers: ['Alt'] })
    await expect(hud.locator('#utTitle')).toContainText('Hero · <button>')
    await hud.locator('#utTabInspect').click()
    await expect(hud.locator('#utInspectBody')).toContainText('Hero.tsx:3')
    await hud.locator('#utTabTune').click()

    // Click "Full" preset -> automatically syncs 1-line diff to `src/Hero.tsx` without clicking Apply!
    await hud.locator('.ut-chip', { hasText: 'Full' }).click()
    await expect
      .poll(async () => readFile(heroPath, 'utf8'))
      .toContain('className={cn("px-4 py-2 rounded-full", active && "bg-indigo-600")}')
  } finally {
    child.kill('SIGTERM')
    appDevServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('Mobile Real-Device Bottom-Sheet + Auto Disk Writeback + MCP: Mobile taps element, tunes styles & auto-syncs Vue scoped CSS', async ({
  browser
}) => {
  expect(encodeQrMatrix('http://192.168.1.18:5173/').length).toBeGreaterThanOrEqual(25)
  expect(renderQrSvg('http://192.168.1.18:5173')).toContain('<svg')

  const work = await mkdtemp(join(tmpdir(), 'uitune-multi-'))
  await mkdir(join(work, 'src'), { recursive: true })
  const vuePath = join(work, 'src/CheckoutBar.vue')
  await writeFile(
    vuePath,
    `<template>\n  <div class="bar">\n    <button class="pay-btn">Pay $19</button>\n  </div>\n</template>\n<style scoped>\n.pay-btn {\n  padding: 8px 16px;\n  border-radius: 8px;\n}\n</style>\n`,
    'utf8'
  )

  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><head><style>.pay-btn{padding:8px 16px;border-radius:8px;background:#0d9488;color:#fff}</style></head><body><div class="bar"><button id="payBtn" class="pay-btn" data-uitune-src="src/CheckoutBar.vue:3">Pay $19</button></div></body></html>'
    )
  })
  await new Promise<void>((ok) => devServer.listen(0, '127.0.0.1', () => ok()))
  const devPort = (devServer.address() as { port: number }).port

  const child = spawn(
    process.execPath,
    [resolve('scripts/bridge.mjs'), work, '--port', '0', '--url', `http://127.0.0.1:${devPort}`],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )

  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'
  })

  try {
    const info = await waitBridgeReady(child)
    const mobilePage = await mobileCtx.newPage()
    await mobilePage.goto(info.url + '/')

    const hud = mobilePage.locator('#__uitune_hud_host')
    await hud.locator('#utPickBtn').click()
    await mobilePage.locator('#payBtn').click()
    await expect(hud.locator('#utTitle')).toContainText('<button>')

    // Edit Radius to 24px directly in mobile bottom-sheet -> morphs at 60fps AND Vue file auto-syncs on disk!
    const radiusInput = hud.locator('input[data-prop="border-radius"]')
    await radiusInput.fill('24px')
    await expect(mobilePage.locator('#payBtn')).toHaveCSS('border-radius', '24px')
    await expect.poll(async () => readFile(vuePath, 'utf8')).toContain('border-radius: 24px;')

    // Query `--mcp` stdio server and confirm it sees the mobile device + 24px synced tweak
    const mcp = spawn(process.execPath, [resolve('scripts/mcp.mjs'), work], {
      stdio: ['pipe', 'pipe', 'pipe']
    })
    try {
      const promptRes = await new Promise<any>((ok, fail) => {
        const timer = setTimeout(() => fail(Error('MCP timeout')), 5000)
        mcp.stdout.on('data', (chunk) => {
          for (const line of String(chunk).split('\n').filter(Boolean)) {
            const parsed = JSON.parse(line)
            if (parsed.id === 10) {
              clearTimeout(timer)
              ok(parsed)
            }
          }
        })
        mcp.stdin.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 10,
            method: 'tools/call',
            params: { name: 'get_visual_handoff_prompt', arguments: {} }
          }) + '\n'
        )
      })
      const text = promptRes.result.content[0].text as string
      expect(text).toContain('mobile')
      expect(text).toContain('390×844')
      expect(text).toContain('src/CheckoutBar.vue:3')
      expect(text).toContain('24px')
    } finally {
      mcp.kill('SIGTERM')
    }
  } finally {
    await mobileCtx.close()
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('Architecture Review Regressions (P0-1..P0-4, P1-1, 1250-file O(1) fast-path & multi-tab draft isolation)', async ({
  browser
}) => {
  const work = await mkdtemp(join(tmpdir(), 'uitune-arch-reg-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({ name: 'arch-reg', dependencies: { tailwindcss: '^4.0.0' } }),
    'utf8'
  )

  // --- P1-1: Vite plugin lexical scanner NEVER corrupts strings, template literals, or comments ---
  const plugin = uituneVitePlugin()
  plugin.configResolved?.({ root: work })
  const trickyTsx = [
    '// <div>line comment</div>',
    '/* <button>block comment</button> */',
    'const strA = "<div>Hello</div>"',
    "const strB = '<span>World</span>'",
    'const tpl = `<section>${strA}</section>`',
    'export function Toolbar() {',
    '  return <div><button>Edit</button><button id="save">Save</button></div>',
    '}'
  ].join('\n')
  const stamped = plugin.transform!(trickyTsx, join(work, 'src/Toolbar.tsx'))
  expect(stamped).not.toBeNull()
  expect(stamped!.code).toContain('const strA = "<div>Hello</div>"')
  expect(stamped!.code).toContain("const strB = '<span>World</span>'")
  expect(stamped!.code).toContain('const tpl = `<section>${strA}</section>`')
  expect(stamped!.code).toContain('// <div>line comment</div>')
  expect(stamped!.code).toContain('/* <button>block comment</button> */')
  // Both buttons on line 7 receive distinct `line:col` coordinates!
  expect(stamped!.code).toContain(
    '<button data-uitune-src="src/Toolbar.tsx:7:15">Edit</button><button data-uitune-src="src/Toolbar.tsx:7:36" id="save">Save</button>'
  )

  // --- 1,250+ unrelated `.ts` files before `src/Zebra.tsx` (verifies O(1) fast-path & no 1,200 cap starvation) ---
  await Promise.all(
    Array.from({ length: 1250 }, (_, idx) =>
      writeFile(
        join(work, `src/a_${String(idx).padStart(4, '0')}.ts`),
        `export const v${idx} = ${idx}\n`,
        'utf8'
      )
    )
  )

  // --- P0-1 files: same-line unclassed buttons + truly ambiguous twin buttons ---
  const sameLinePath = join(work, 'src/Zebra.tsx')
  await writeFile(
    sameLinePath,
    'export const Zebra = () => (\n  <div><button>Edit</button><button id="save">Save</button></div>\n)\n',
    'utf8'
  )
  const ambigPath = join(work, 'src/Ambiguous.tsx')
  const ambigOrig =
    'export const Ambiguous = () => (\n  <div><button>Act</button><button>Act</button></div>\n)\n'
  await writeFile(ambigPath, ambigOrig, 'utf8')

  // --- P0-2 files: simultaneous TSX text edit + external CSS rule edit ---
  const crossTsxPath = join(work, 'src/ActionRow.tsx')
  const crossCssPath = join(work, 'src/action-row.css')
  await writeFile(
    crossTsxPath,
    'export const ActionRow = () => <button className="ext-cta">Save</button>\n',
    'utf8'
  )
  await writeFile(crossCssPath, '.ext-cta {\n  border-radius: 4px;\n}\n', 'utf8')

  // --- P0-3 files: two Vue SFCs sharing identical `<style scoped> .cta` selector ---
  const vueAPath = join(work, 'src/CompA.vue')
  const vueBPath = join(work, 'src/CompB.vue')
  const vueAOrig =
    '<template>\n  <button class="cta">Alpha</button>\n</template>\n<style scoped>\n.cta {\n  border-radius: 4px;\n}\n</style>\n'
  const vueBOrig =
    '<template>\n  <button class="cta">Beta</button>\n</template>\n<style scoped>\n.cta {\n  border-radius: 4px;\n}\n</style>\n'
  await writeFile(vueAPath, vueAOrig, 'utf8')
  await writeFile(vueBPath, vueBOrig, 'utf8')

  // --- P0-4 file: concurrent `/quick-patch` writes to the same CSS rule ---
  const raceCssPath = join(work, 'src/race.css')
  await writeFile(raceCssPath, '.race-btn {\n  padding: 6px;\n  border-radius: 4px;\n}\n', 'utf8')

  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><head><style>.ext-cta{border-radius:4px}.race-btn{padding:6px;border-radius:4px}</style></head><body>' +
        '<button id="b1" class="ext-cta" data-uitune-src="src/ActionRow.tsx:1:32">Done</button>' +
        '<button id="b2" class="race-btn">Other</button>' +
        '</body></html>'
    )
  })
  await new Promise<void>((ok) => devServer.listen(0, '127.0.0.1', () => ok()))
  const devPort = (devServer.address() as { port: number }).port

  const child = spawn(
    process.execPath,
    [resolve('scripts/bridge.mjs'), work, '--port', '0', '--url', `http://127.0.0.1:${devPort}`],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )

  try {
    const info = await waitBridgeReady(child)
    const headers = { 'Content-Type': 'application/json', 'X-Uitune-Token': info.token }

    // 1) P0-1 + 1,250-file fast-path: line-only anchor with 2 unclassed buttons on line 2 patches ONLY #save!
    const p1Res = await fetch(`${info.url}/quick-patch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        element: {
          tag: 'button',
          id: 'save',
          className: '',
          text: 'Save',
          sourceFile: 'src/Zebra.tsx',
          sourceLine: 2
        },
        tweaks: [{ prop: 'border-radius', before: '0px', after: '9999px' }]
      })
    })
    expect(p1Res.status).toBe(200)
    const zebraAfter = await readFile(sameLinePath, 'utf8')
    expect(zebraAfter).toContain(
      '<button>Edit</button><button className="rounded-full" id="save">Save</button>'
    )

    // Truly ambiguous twin buttons without col/id MUST be rejected (422), leaving file untouched!
    const ambRes = await fetch(`${info.url}/quick-patch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        element: {
          tag: 'button',
          className: '',
          text: 'Act',
          sourceFile: 'src/Ambiguous.tsx',
          sourceLine: 2
        },
        tweaks: [{ prop: 'border-radius', before: '0px', after: '9999px' }]
      })
    })
    expect(ambRes.status).toBe(422)
    expect(await readFile(ambigPath, 'utf8')).toBe(ambigOrig)

    // 2) P0-2: Simultaneous TSX text edit ("Save" -> "Done") + external CSS edit (`border-radius: 9999px`)
    const p2Res = await fetch(`${info.url}/quick-patch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        element: {
          tag: 'button',
          className: 'ext-cta',
          text: 'Save',
          sourceFile: 'src/ActionRow.tsx',
          sourceLine: 1
        },
        nextText: 'Done',
        tweaks: [{ prop: 'border-radius', before: '4px', after: '9999px' }]
      })
    })
    const p2Body = await p2Res.json()
    expect(p2Res.status).toBe(200)
    expect(p2Body.paths).toEqual(
      expect.arrayContaining(['src/ActionRow.tsx', 'src/action-row.css'])
    )
    expect(await readFile(crossTsxPath, 'utf8')).toContain('>Done</button>')
    expect(await readFile(crossCssPath, 'utf8')).toContain('border-radius: 9999px;')

    // 3) P0-3: Resetting CompA.vue `.cta` MUST NOT reset CompB.vue `.cta`!
    await fetch(`${info.url}/quick-patch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        element: { tag: 'button', className: 'cta', sourceFile: 'src/CompA.vue', sourceLine: 2 },
        tweaks: [{ prop: 'border-radius', before: '4px', after: '16px' }]
      })
    })
    await fetch(`${info.url}/quick-patch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        element: { tag: 'button', className: 'cta', sourceFile: 'src/CompB.vue', sourceLine: 2 },
        tweaks: [{ prop: 'border-radius', before: '4px', after: '24px' }]
      })
    })
    const resetARes = await fetch(`${info.url}/reset`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        element: { tag: 'button', className: 'cta', sourceFile: 'src/CompA.vue', sourceLine: 2 }
      })
    })
    const resetABody = await resetARes.json()
    expect(resetABody.undoneCount).toBe(1)
    expect(await readFile(vueAPath, 'utf8')).toBe(vueAOrig)
    expect(await readFile(vueBPath, 'utf8')).toContain('border-radius: 24px;')

    // 4) P0-4: Concurrent `/quick-patch` writes to `.race-btn` preserve BOTH radius and padding!
    const [r1, r2] = await Promise.all([
      fetch(`${info.url}/quick-patch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          element: { tag: 'button', className: 'race-btn' },
          tweaks: [{ prop: 'border-radius', before: '4px', after: '20px' }]
        })
      }),
      fetch(`${info.url}/quick-patch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          element: { tag: 'button', className: 'race-btn' },
          tweaks: [{ prop: 'padding', before: '6px', after: '18px' }]
        })
      })
    ])
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)
    const raceAfter = await readFile(raceCssPath, 'utf8')
    expect(raceAfter).toContain('border-radius: 20px;')
    expect(raceAfter).toContain('padding: 18px;')

    // 5) Multi-tab broadcast isolation: Tab A commits on #b1 while Tab B holds an unsaved manual draft on #b2!
    const ctxA = await browser.newContext()
    const ctxB = await browser.newContext()
    try {
      const pageA = await ctxA.newPage()
      const pageB = await ctxB.newPage()
      await pageA.goto(info.url + '/')
      await pageB.goto(info.url + '/')

      // Pause Tab B into Manual mode, pick #b2, and stage an unsaved 28px radius preview
      await pageB.locator('#b2').click({ modifiers: ['Alt'] })
      const hudB = pageB.locator('#__uitune_hud_host')
      await hudB.locator('#utHmrToggle').click()
      await hudB.locator('input[data-prop="border-radius"]').fill('28px')
      await expect(pageB.locator('#b2')).toHaveCSS('border-radius', '28px')

      // Tab A picks #b1 and commits a radius change
      await pageA.locator('#b1').click({ modifiers: ['Alt'] })
      const hudA = pageA.locator('#__uitune_hud_host')
      await hudA.locator('input[data-prop="border-radius"]').fill('12px')
      await hudA.locator('#utApplyBtn').click()
      await expect(hudA.locator('#utStatus')).toContainText('action-row.css')

      // Wait past broadcast + 340ms timer and confirm Tab B's unsaved 28px draft on #b2 is STILL intact!
      await pageB.waitForTimeout(450)
      await expect(pageB.locator('#b2')).toHaveCSS('border-radius', '28px')
    } finally {
      await ctxA.close()
      await ctxB.close()
    }
  } finally {
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('Disk writes reject stale coordinates, dynamic bindings and ambiguous styles without partial changes', async () => {
  const work = await mkdtemp(join(tmpdir(), 'uitune-literals-'))
  const child = spawn(process.execPath, [resolve('scripts/bridge.mjs'), work, '--port', '0'])
  try {
    const info = await waitBridgeReady(child)
    const jsx = join(work, 'Panel.tsx')
    const css = join(work, 'theme.css')
    const prefix = 'export const Panel=()=> '
    const element = {
      sourceFile: 'Panel.tsx',
      sourceLine: 1,
      sourceCol: prefix.length + 1,
      tag: 'button',
      text: 'Save'
    }
    const tweaks = [{ prop: 'border-radius', before: '4px', after: '18px' }]
    const patch = async (overrides: object = {}, nextText?: string) =>
      fetch(info.url + '/quick-patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': info.token },
        body: JSON.stringify({ element: { ...element, ...overrides }, tweaks, nextText })
      })
    const original = prefix + '<button style={{ color: "blue", }}>Save</button>'
    await writeFile(jsx, original)
    expect((await patch({ sourceCol: element.sourceCol + 1 })).status).toBe(422)
    expect((await patch({ text: 'Stale' })).status).toBe(422)
    expect(await readFile(jsx, 'utf8')).toBe(original)
    expect((await patch({}, 'Save {draft')).status).toBe(200)
    const output = await readFile(jsx, 'utf8')
    expect(output).toContain('Save &#123;draft')
    expect(output).toContain('borderRadius: "18px"')
    const parsed = ts.transpileModule(output, {
      fileName: 'Panel.tsx',
      compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext },
      reportDiagnostics: true
    })
    expect(parsed.diagnostics).toEqual([])
    for (const binding of [
      '{{ borderRadius: Math.max(4, 6) }}',
      '{{ ...defaults, color: "blue" }}',
      '{styles}'
    ]) {
      const dynamic = prefix + '<button style=' + binding + '>Save</button>'
      await writeFile(jsx, dynamic)
      expect((await patch({}, 'Done')).status).toBe(422)
      expect(await readFile(jsx, 'utf8')).toBe(dynamic)
    }
    const vue = '<template><button :style="styles">Save</button></template>'
    await writeFile(join(work, 'Row.vue'), vue)
    expect((await patch({ sourceFile: 'Row.vue', sourceCol: 11 })).status).toBe(422)
    expect(await readFile(join(work, 'Row.vue'), 'utf8')).toBe(vue)
    const button = prefix + '<button className="cta">Save</button>'
    await writeFile(jsx, button)
    const repeated = '.cta{border-radius:4px}.cta{border-radius:4px}'
    await writeFile(css, repeated)
    expect((await patch({ className: 'cta' }, 'Done')).status).toBe(422)
    expect(await readFile(css, 'utf8')).toBe(repeated)
    expect(await readFile(jsx, 'utf8')).toBe(button)
    const unrelated = '.sidebar .cta{border-radius:4px}'
    await writeFile(css, unrelated)
    expect((await patch({ className: 'cta' })).status).toBe(200)
    expect(await readFile(css, 'utf8')).toBe(unrelated)
    expect(await readFile(jsx, 'utf8')).toContain('borderRadius: "18px"')
  } finally {
    child.kill('SIGTERM')
    await rm(work, { recursive: true, force: true })
  }
})

test('The Vite plugin skips generated assets and limits edits to the configured source root', () => {
  const root = resolve('workspace/app')
  const shared = resolve(root, '../ui/Panel.svelte')
  const code = '<button>Toggle</button>'
  const app = uituneVitePlugin()
  app.configResolved!({ root })
  expect(app.transform!(code, shared)).toBeNull()
  const workspace = uituneVitePlugin({ sourceRoot: '..' })
  workspace.configResolved!({ root, plugins: [{ name: 'vite-plugin-sveltekit-setup' }] })
  expect(workspace.transform!(code, shared)?.code).toContain(
    'data-uitune-src="ui/Panel.svelte:1:1"'
  )
  expect(workspace.transform!(code, resolve(root, '../../outside/Panel.svelte'))).toBeNull()
  for (const query of ['?raw', '?import&raw', '?url', '?svelte&type=style', '?vue&type=template']) {
    expect(
      workspace.transform!('export default "<button>Toggle</button>"', shared + query)
    ).toBeNull()
  }
  const client = resolve(root, 'node_modules/vite/dist/client/client.mjs')
  expect(workspace.transform!('export {}', client)?.code).toContain('/__uitune.js')
  expect(workspace.transform!('export {}', client, { ssr: true })).toBeNull()
  expect(app.transform!('export {}', client)).toBeNull()
})

test('Only static declarations beside Vue theme and Svelte progress bindings are writable', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'uitune-bindings-'))
  const child = spawn(process.execPath, [resolve('scripts/bridge.mjs'), dir, '--port', '0'])
  try {
    const info = await waitBridgeReady(child)
    for (const [file, source, dynamic] of [
      [
        'Result.vue',
        '<template><div class="result"></div></template>\n<style scoped>.result {color: v-bind(\'theme.primary\'); padding: 5px;}</style>',
        'color'
      ],
      ['Bar.svelte', '<div style="width: {state.current}%; padding: 5px;"></div>', 'width'],
      ['Row.svelte', '<div style:width={state.current} style="padding: 5px;"></div>', 'width'],
      [
        'Panel.vue',
        '<template><div style="color:var(--accent); padding: 5px;"></div></template>',
        'color'
      ]
    ]) {
      const path = join(dir, file)
      await writeFile(path, source)
      const post = async (prop: string) =>
        fetch(info.url + '/quick-patch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': info.token },
          body: JSON.stringify({
            element: {
              sourceFile: file,
              tag: 'div',
              sourceLine: 1,
              sourceCol: source.indexOf('<div') + 1,
              className: 'result'
            },
            tweaks: [{ prop, before: '5px', after: prop === 'color' ? '#123456' : '12px' }]
          })
        })
      expect((await post(dynamic)).status, file).toBe(422)
      expect(await readFile(path, 'utf8')).toBe(source)
      expect((await post('padding')).status, file).toBe(200)
      expect(await readFile(path, 'utf8')).toBe(source.replace('5px', '12px'))
    }
  } finally {
    child.kill('SIGTERM')
    await rm(dir, { recursive: true, force: true })
  }
})
