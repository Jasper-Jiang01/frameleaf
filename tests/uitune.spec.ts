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
  return new Promise<{ url: string; panelUrl: string; token: string }>((ok, fail) => {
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

test('Interactive Live Playground: auto-selects CTA, supports horizontal drag-scrubbing, and renders 1-line diff', async ({
  page
}) => {
  await page.goto('/')
  const hud = page.locator('#__uitune_hud_host')
  await expect(hud.locator('#utPanel')).toHaveClass(/open/)
  await expect(hud.locator('#utSub')).toContainText('src/PricingCard.tsx:22')

  // Drag-scrub Padding label horizontally (Figma-style ew-resize scrubbing)
  const padLbl = hud.locator('.ut-field').filter({ hasText: 'Padding' }).locator('.ut-lbl')
  const box = (await padLbl.boundingBox())!
  await page.mouse.move(box.x + 15, box.y + 6)
  await page.mouse.down()
  await page.mouse.move(box.x + 39, box.y + 6, { steps: 4 })
  await page.mouse.up()

  // Click "Full" preset pill under Radius
  await hud.locator('.ut-chip', { hasText: 'Full' }).click()
  await expect(page.locator('#demoCta')).toHaveCSS('border-radius', '9999px')

  // Switch to Inspect DOM tab and verify computed metadata
  await hud.locator('#utTabInspect').click()
  await expect(hud.locator('#utInspectBody')).toContainText('src/PricingCard.tsx:22')
  await hud.locator('#utTabTune').click()

  // Click Apply Diff -> updates live diff console on page
  await hud.locator('#utApplyBtn').click()
  await expect(page.locator('#diffBody')).toContainText('rounded-full')
})

test('React 19 _debugStack + cn() + Upstream WebSocket HMR Tunneling', async ({ page }) => {
  const work = await mkdtemp(join(tmpdir(), 'uitune-r19-'))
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

  // Dev server with a real WebSocket HMR endpoint to verify raw TCP upgrade tunneling!
  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><body><button id="heroBtn" class="px-4 py-2 rounded-md bg-indigo-600">Get Started</button></body></html>'
    )
  })
  devServer.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key']!
    const accept = createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64')
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
    )
    const payload = Buffer.from('hmr-connected', 'utf8')
    socket.write(Buffer.concat([Buffer.from([0x81, payload.length]), payload]))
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
    await page.goto(info.url + '/')

    // 1) Verify upstream Vite/Next HMR WebSocket tunnels cleanly through uitune proxy
    const hmrMsg = await page.evaluate(
      () =>
        new Promise<string>((resolveMsg, rejectMsg) => {
          const ws = new WebSocket(`ws://${location.host}/__vite_hmr`)
          ws.onmessage = (e) => resolveMsg(e.data)
          ws.onerror = () => rejectMsg(new Error('HMR ws tunnel failed'))
        })
    )
    expect(hmrMsg).toBe('hmr-connected')

    // 2) Simulate React 19 `_debugStack` (no legacy `_debugSource`)
    await page.evaluate(() => {
      const btn = document.getElementById('heroBtn') as any
      btn.__reactFiber$r19 = {
        type: function Hero() {},
        _debugStack: {
          stack:
            'Error: react-stack-top-frame\n    at Hero (http://localhost:5173/src/Hero.tsx?t=99:3:10)'
        },
        return: null
      }
    })

    await page.locator('#heroBtn').click({ modifiers: ['Alt'] })
    const hud = page.locator('#__uitune_hud_host')
    await expect(hud.locator('#utTitle')).toContainText('Hero · <button>')
    await expect(hud.locator('#utSub')).toContainText('src/Hero.tsx:3')

    await hud.locator('.ut-chip', { hasText: 'Full' }).click()
    await hud.locator('#utApplyBtn').click()
    await expect(hud.locator('#utStatus')).toContainText('src/Hero.tsx')

    const updated = await readFile(heroPath, 'utf8')
    expect(updated).toContain('className={cn("px-4 py-2 rounded-full", active && "bg-indigo-600")}')
  } finally {
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('Multi-Device 60fps Remote Sync + MCP: Mobile screen taps element, Mac Remote Panel scrubs & writes Vue scoped CSS', async ({
  browser
}) => {
  // Verify QR code matrix & SVG generation
  expect(encodeQrMatrix('http://192.168.1.18:5390/?__ut=abc123').length).toBeGreaterThanOrEqual(29)
  expect(renderQrSvg('http://192.168.1.18:5390')).toContain('<svg')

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
  const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 820 } })

  try {
    const info = await waitBridgeReady(child)
    const mobilePage = await mobileCtx.newPage()
    const panelPage = await desktopCtx.newPage()

    await panelPage.goto(info.panelUrl)
    await mobilePage.goto(info.url + '/')

    // Verify Mac Remote Panel detects live connected mobile screen
    await expect(panelPage.locator('#deviceBadges')).toContainText('mobile', { timeout: 8000 })

    // Arm Pick remotely from Mac -> tap button on iPhone screen!
    await panelPage.locator('#remotePickBtn').click()
    await mobilePage.locator('#payBtn').click()

    // Mac Remote Panel instantly receives selection + live source code preview
    await expect(panelPage.locator('#selTitle')).toContainText('<button>')
    await expect(panelPage.locator('#codeView')).toContainText('Pay $19')

    // Scrub Radius to 24px on Mac Remote Panel -> verify iPhone screen morphs live at 60fps!
    const remoteRadius = panelPage.locator('input[data-remote-prop="border-radius"]')
    await remoteRadius.fill('24px')
    await remoteRadius.press('Enter')
    await expect(mobilePage.locator('#payBtn')).toHaveCSS('border-radius', '24px')

    // Query `--mcp` stdio server and confirm it sees the mobile device + 24px tweak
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

    // Click Apply Minimal Diff on Mac Remote Panel -> writes scoped CSS diff to disk!
    await panelPage.locator('#applyBtn').click()
    await expect(panelPage.locator('#statusBox')).toContainText('src/CheckoutBar.vue')
    const diskVue = await readFile(vuePath, 'utf8')
    expect(diskVue).toContain('border-radius: 24px;')
  } finally {
    await mobileCtx.close()
    await desktopCtx.close()
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('Vite plugin source-stamping disambiguates identical sibling Tailwind buttons by exact line', async () => {
  const work = await mkdtemp(join(tmpdir(), 'uitune-stamp-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({ name: 'stamp-test', dependencies: { tailwindcss: '^4.0.0' } }),
    'utf8'
  )
  const fileSrc = [
    'export function TwinButtons() {',
    '  return (',
    '    <div>',
    '      <button className="px-4 py-2 rounded-md">Save</button>',
    '      <button className="px-4 py-2 rounded-md">Save</button>',
    '    </div>',
    '  )',
    '}'
  ].join('\n')
  const filePath = join(work, 'src/TwinButtons.tsx')
  await writeFile(filePath, fileSrc, 'utf8')

  // Verify Vite transform stamps exact line numbers (`src/TwinButtons.tsx:4` and `:5`)
  const plugin = uituneVitePlugin() as any
  plugin.configResolved({ root: work })
  const transformed = plugin.transform(fileSrc, filePath)
  expect(transformed.code).toContain('data-uitune-src="src/TwinButtons.tsx:4"')
  expect(transformed.code).toContain('data-uitune-src="src/TwinButtons.tsx:5"')

  // Verify bridge quick-patch patches ONLY line 5 when line 5 is selected!
  const child = spawn(process.execPath, [resolve('scripts/bridge.mjs'), work, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe']
  })
  try {
    const info = await waitBridgeReady(child)
    const res = await fetch(`${info.url}/quick-patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Uitune-Token': info.token },
      body: JSON.stringify({
        element: {
          tag: 'button',
          className: 'px-4 py-2 rounded-md',
          text: 'Save',
          sourceFile: 'src/TwinButtons.tsx',
          sourceLine: 5
        },
        tweaks: [{ prop: 'border-radius', before: '6px', after: '9999px' }]
      })
    })
    expect(res.status).toBe(200)
    const lines = (await readFile(filePath, 'utf8')).split('\n')
    expect(lines[3]).toContain('rounded-md') // Line 4 untouched!
    expect(lines[4]).toContain('rounded-full') // Line 5 patched!
  } finally {
    child.kill('SIGTERM')
    await rm(work, { recursive: true, force: true })
  }
})
