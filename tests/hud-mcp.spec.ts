import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('In-Page Floating HUD + Zero-Dep MCP: Alt+Click tweaks Tailwind on live localhost and streams selection to MCP', async ({
  page
}) => {
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-hud-mcp-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({
      name: 'hud-demo',
      dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' }
    }),
    'utf8'
  )
  const appPath = join(work, 'src/App.tsx')
  await writeFile(
    appPath,
    'export default function App() {\n  return <button className="px-4 py-2 rounded-lg bg-indigo-600 text-white">Ship Fast</button>\n}\n',
    'utf8'
  )

  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><body><button class="px-4 py-2 rounded-lg bg-indigo-600 text-white">Ship Fast</button></body></html>'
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
    const info = await new Promise<{ url: string; token: string }>((ok, fail) => {
      let buf = ''
      const timer = setTimeout(() => fail(Error('bridge startup timeout')), 8000)
      child.stdout.on('data', (chunk) => {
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

    // 1. Open proxied localhost directly (window.parent === window -> mounts Shadow-DOM Floating HUD)
    await page.goto(info.url + '/')
    const btn = page.locator('button', { hasText: 'Ship Fast' })
    await expect(btn).toBeVisible()

    // Alt+Click directly on the live page button to open Floating HUD inspector
    await btn.click({ modifiers: ['Alt'] })
    const hudHost = page.locator('#__frameleaf_hud_host')
    await expect(hudHost.locator('#flPanel')).toHaveClass(/open/)
    await expect(hudHost.locator('#flTitle')).toContainText('<button>')

    // Tweak Radius input in Floating HUD to 24px
    const radiusField = hudHost
      .locator('.fl-field')
      .filter({ hasText: /Radius|圆角/ })
      .locator('input[type="text"]')
    await radiusField.fill('24px')
    await radiusField.press('Enter')

    // 2. Query Zero-Dependency MCP Server (`scripts/mcp.mjs`) over stdio JSON-RPC
    const mcp = spawn(process.execPath, [resolve('scripts/mcp.mjs'), work], {
      stdio: ['pipe', 'pipe', 'pipe']
    })
    try {
      const callMcp = (reqObj: Record<string, unknown>) =>
        new Promise<Record<string, any>>((ok, fail) => {
          const timer = setTimeout(() => fail(Error('MCP timeout')), 5000)
          const onData = (chunk: Buffer) => {
            const lines = String(chunk).split('\n').filter(Boolean)
            for (const line of lines) {
              const parsed = JSON.parse(line)
              if (parsed.id === reqObj.id) {
                clearTimeout(timer)
                mcp.stdout.off('data', onData)
                ok(parsed)
              }
            }
          }
          mcp.stdout.on('data', onData)
          mcp.stdin.write(JSON.stringify(reqObj) + '\n')
        })

      const initRes = await callMcp({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05' }
      })
      expect(initRes.result.serverInfo.name).toBe('frameleaf')

      const promptRes = await callMcp({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_visual_handoff_prompt', arguments: {} }
      })
      const promptText = promptRes.result.content[0].text as string
      expect(promptText).toContain('border-radius')
      expect(promptText).toContain('24px')
      expect(promptText).toContain('Ship Fast')
    } finally {
      mcp.kill('SIGTERM')
    }

    // 3. Click "Apply Diff" in Floating HUD -> writes minimal Tailwind diff directly to disk!
    await hudHost.locator('#flApply').click()
    await expect(hudHost.locator('#flStatus')).toContainText('src/App.tsx')

    const onDisk = await readFile(appPath, 'utf8')
    expect(onDisk).toContain('className="px-4 py-2 bg-indigo-600 text-white rounded-3xl"')
  } finally {
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('English locale (?lang=en) generates idiomatic English AI Handoff prompt without Chinese leakage', async ({
  page
}) => {
  await page.goto('/?lang=en&demo=react&mode=split')
  await page.getByRole('button', { name: 'Trust & Preview' }).click()
  const paper = page.frameLocator('.livePaper iframe')
  await paper.locator('button.save').first().click()

  await page.locator('.bottomControl').getByRole('button', { name: 'AI Handoff' }).click()
  const dialog = page.getByRole('dialog', { name: 'AI Handoff & Verification' })
  await expect(dialog).toBeVisible()

  const preview = dialog.getByLabel('AI context preview')
  await expect(preview).toContainText('# Frameleaf Visual Context for Coding Agent')
  await expect(preview).toContainText('src/components/NoteCard.tsx')
  await expect(preview).toContainText('Minimal-Diff Guardrails')
})
