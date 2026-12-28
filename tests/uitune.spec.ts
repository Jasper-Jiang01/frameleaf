import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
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
  expect(transformed.code).toContain('data-uitune-src="src/TwinButtons.tsx:4"')
  expect(transformed.code).toContain('data-uitune-src="src/TwinButtons.tsx:5"')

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
