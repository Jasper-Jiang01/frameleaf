import { test, expect } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { spawn } from 'node:child_process'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('surfaces pre-run project diagnostics for Tailwind, missing deps, Sass, and dynamic bindings', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })

  const archive = Buffer.from(
    zipSync({
      'package.json': strToU8(
        JSON.stringify({
          name: 'complex-app',
          dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0', 'lucide-react': '^0.400.0' }
        })
      ),
      'index.html': strToU8(
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      ),
      'src/index.css': strToU8('@import "tailwindcss";\n'),
      'src/extra.scss': strToU8('$brand: #12634e; .box { color: $brand; }\n'),
      'src/main.tsx': strToU8(
        "import { createRoot } from 'react-dom/client'\nimport App from './App'\nimport './index.css'\ncreateRoot(document.getElementById('root')!).render(<App />)\n"
      ),
      'src/App.tsx': strToU8(
        "import { Heart } from 'lucide-react'\nexport default function App({ active = false }) {\n  return <button className={active ? 'bg-emerald-700' : 'bg-slate-900'}><Heart /></button>\n}\n"
      )
    })
  )

  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'complex-app.zip', mimeType: 'application/zip', buffer: archive })

  const diag = page.getByLabel('项目导入诊断')
  await expect(diag).toBeVisible()
  await expect(diag).toContainText('已识别 Tailwind CSS')
  await expect(diag).toContainText('检测到 1 个未内置依赖')
  await expect(diag).toContainText('lucide-react')
  await expect(diag).toContainText('包含预处理器样式（1 个文件）')
  await expect(diag).toContainText('1 个组件含动态类名绑定')
})

test('local dev bridge applies verified minimal patches and rejects stale conflicts with 409', async () => {
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-bridge-'))
  await cp(resolve('examples/react-notes'), work, { recursive: true })
  const port = 0 // Let the OS allocate an available loopback port.
  const child = spawn(
    process.execPath,
    [resolve('scripts/bridge.mjs'), work, '--port', String(port)],
    {
      stdio: ['ignore', 'pipe', 'pipe']
    }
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

    const health = await fetch(info.url + '/health').then((r) => r.json())
    expect(health.ok).toBe(true)
    expect(health.filesCount).toBeGreaterThanOrEqual(5)

    const cssPath = join(work, 'src/styles.css')
    const before = await readFile(cssPath, 'utf8')
    const target = 'border-radius: 12px;'
    const from = before.indexOf(target)
    expect(from).toBeGreaterThan(0)

    // Missing token -> 401
    const unauth = await fetch(info.url + '/patch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: 'src/styles.css',
        from,
        to: from + target.length,
        insert: 'border-radius: 24px;',
        expected: target
      })
    })
    expect(unauth.status).toBe(401)

    // Valid token + matching expected -> 200 and minimal disk update
    const okRes = await fetch(info.url + '/patch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Frameleaf-Token': info.token },
      body: JSON.stringify({
        path: 'src/styles.css',
        from,
        to: from + target.length,
        insert: 'border-radius: 24px;',
        expected: target
      })
    })
    expect(okRes.status).toBe(200)
    const after = await readFile(cssPath, 'utf8')
    expect(after).toBe(before.replace(target, 'border-radius: 24px;'))

    // Stale expected baseline -> 409 Conflict, disk untouched
    const conflict = await fetch(info.url + '/patch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Frameleaf-Token': info.token },
      body: JSON.stringify({
        path: 'src/styles.css',
        from,
        to: from + target.length,
        insert: 'border-radius: 32px;',
        expected: target
      })
    })
    expect(conflict.status).toBe(409)
    expect(await readFile(cssPath, 'utf8')).toBe(after)
  } finally {
    child.kill('SIGTERM')
    await rm(work, { recursive: true, force: true })
  }
})
