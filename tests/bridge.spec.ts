import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { patchBridgeCssSources } from '../src/web/bridgeCss'
import { matchBridgeComponentFile, patchBridgeTailwind } from '../src/web/bridgeClient'
import { source, type Project } from '../src/web/project'

test('M2: connects to live local Dev Server via bridge, picks elements on canvas, and writes diff to disk', async ({
  page
}) => {
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-m2-bridge-'))
  await mkdir(join(work, 'src'), { recursive: true })
  const appPath = join(work, 'src/App.tsx')
  const cssPath = join(work, 'src/styles.css')
  await writeFile(
    appPath,
    'export default function App() {\n  return <button className="hero-btn">Buy now</button>\n}\n',
    'utf8'
  )
  await writeFile(
    cssPath,
    '.hero-btn {\n  padding: 12px 20px;\n  border-radius: 12px;\n}\n',
    'utf8'
  )

  // Start a tiny local HTTP dev server serving the rendered app HTML.
  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><head><style>.hero-btn{padding:12px 20px;border-radius:12px;background:#12634e;color:#fff}</style></head><body><button class="hero-btn">Buy now</button><button class="hero-btn">Second</button><button class="other">Other</button></body></html>'
    )
  })
  await new Promise<void>((ok) => devServer.listen(0, '127.0.0.1', () => ok()))
  const devPort = (devServer.address() as { port: number }).port

  // Start Frameleaf Local Dev Bridge pointing at our temp project + live dev server.
  const bridgePort = 5397
  const child = spawn(
    process.execPath,
    [
      resolve('scripts/bridge.mjs'),
      work,
      '--port',
      String(bridgePort),
      '--url',
      `http://127.0.0.1:${devPort}`
    ],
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

    await page.goto('/')
    await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })

    // Connect via Project Hub -> Local Dev Server.
    await page.getByRole('button', { name: '项目中心' }).click()
    await page.getByLabel('桥接地址').fill(info.url)
    await page.getByLabel('桥接令牌').fill(info.token)
    await page.getByRole('button', { name: '连接并实时渲染' }).click()

    // Verify live Dev Server iframe renders the real button and picks it on click.
    const liveFrame = page.frameLocator('iframe.bridgeFrame')
    await expect(liveFrame.locator('button.hero-btn').first()).toHaveText('Buy now')
    await liveFrame.locator('button.hero-btn').first().click()
    await expect(page.locator('.property')).toContainText('<button>')
    await expect(page.locator('.property')).toContainText('.hero-btn')
    await expect(page.locator('.property')).toContainText('定位源码：src/App.tsx')

    // Edit border-radius right in the Bridge Inspector -> stages CSS diff & writes to disk via /write!
    const radiusInput = page.locator('.property').getByLabel('圆角')
    await radiusInput.fill('24px')
    // Idle editing should stage the draft without pressing Enter.
    const second = liveFrame.locator('button.hero-btn').nth(1)
    await expect(second).toHaveCSS('border-radius', '24px')
    await expect(liveFrame.locator('.other')).not.toHaveCSS('border-radius', '24px')
    await expect(page.locator('.property')).toContainText('.hero-btn 在当前页面匹配 2 个元素')
    await page.getByTitle('撤销修改', { exact: true }).click()
    await expect(second).toHaveCSS('border-radius', '12px')
    await page.getByTitle('重做修改', { exact: true }).click()
    await expect(second).toHaveCSS('border-radius', '24px')
    expect(await readFile(cssPath, 'utf8')).toContain('border-radius: 12px;')
    await page
      .locator('.property')
      .getByRole('button', { name: /查看并应用到本地源码/ })
      .click()
    await expect(page.locator('.changeDialog')).toContainText('.hero-btn 在当前页面匹配 2 个元素')
    const include = page.locator('.changeDialog input[type=checkbox]').first()
    await include.uncheck()
    await expect(second).toHaveCSS('border-radius', '12px')
    await include.check()
    await expect(second).toHaveCSS('border-radius', '24px')
    await page.locator('.changeDialog').getByRole('button', { name: '应用到本地源码' }).click()
    await expect(page.locator('.toast')).toContainText('已通过本地桥接写回 1 个源码文件')
    expect(await readFile(cssPath, 'utf8')).toContain('border-radius: 24px;')

    // Jump to split view, edit source, and apply diff directly to local disk via bridge /write.
    await page.locator('.modebar').getByText('分屏').click()
    await page.locator('.treeList').getByText('App.tsx').click()
    const cm = page.locator('.cm-content')
    await cm.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText(
      'export default function App() {\n  return <button className="hero-btn">Purchase</button>\n}\n'
    )
    await page.locator('.statusbar').getByText('1 项变更').click()
    await page.locator('.changeDialog').getByRole('button', { name: '应用到本地源码' }).click()
    await expect(page.locator('.toast')).toContainText('已通过本地桥接写回 1 个源码文件')

    expect(await readFile(appPath, 'utf8')).toContain('Purchase')
  } finally {
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('v1.1 Bridge: edits static Tailwind className and text directly from live Dev Server and writes minimal diff to disk', async ({
  page
}) => {
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-bridge-tw-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({
      name: 'tw-bridge',
      dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' }
    }),
    'utf8'
  )
  const appPath = join(work, 'src/App.tsx')
  await writeFile(
    appPath,
    'export default function App() {\n  return <button className="px-4 py-2 rounded-lg bg-sky-500">Launch</button>\n}\n',
    'utf8'
  )

  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><body><button class="px-4 py-2 rounded-lg bg-sky-500">Launch</button></body></html>'
    )
  })
  await new Promise<void>((ok) => devServer.listen(0, '127.0.0.1', () => ok()))
  const devPort = (devServer.address() as { port: number }).port

  const bridgePort = 5398
  const child = spawn(
    process.execPath,
    [
      resolve('scripts/bridge.mjs'),
      work,
      '--port',
      String(bridgePort),
      '--url',
      `http://127.0.0.1:${devPort}`
    ],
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

    // Auto-connect via ?bridge=...&token=... (same flow used by `npx frameleaf` CLI).
    await page.goto(
      `/?bridge=${encodeURIComponent(info.url)}&token=${encodeURIComponent(info.token)}`
    )
    const liveFrame = page.frameLocator('iframe.bridgeFrame')
    await expect(liveFrame.locator('button')).toHaveText('Launch', { timeout: 15000 })
    await liveFrame.locator('button').click()

    // 1) Edit border-radius -> replaces rounded-lg with rounded-3xl in className.
    const radiusInput = page.locator('.property').getByLabel('圆角')
    await radiusInput.fill('24px')
    await radiusInput.press('Enter')

    // 2) Edit text -> updates Launch -> Deploy now.
    const textInput = page.locator('.property').getByLabel('文本内容')
    await textInput.fill('Deploy now')
    await textInput.press('Enter')
    await expect(liveFrame.locator('button')).toHaveText('Deploy now')

    // 3) Apply directly to local disk via bridge /write.
    await page
      .locator('.property')
      .getByRole('button', { name: /查看并应用到本地源码/ })
      .click()
    await page.locator('.changeDialog').getByRole('button', { name: '应用到本地源码' }).click()
    await expect(page.locator('.toast')).toContainText('已通过本地桥接写回 1 个源码文件')

    const onDisk = await readFile(appPath, 'utf8')
    expect(onDisk).toContain('className="px-4 py-2 rounded-3xl bg-sky-500"')
    expect(onDisk).toContain('>Deploy now</button>')
  } finally {
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('v1.1 Bridge: selects element via live DOM layer tree and patches JSX inline style={{ ... }} on disk', async ({
  page
}) => {
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-bridge-jsx-'))
  await mkdir(join(work, 'src'), { recursive: true })
  const appPath = join(work, 'src/App.tsx')
  await writeFile(
    appPath,
    'export default function App() {\n  return <button className="pill" style={{ borderRadius: 12, padding: \'8px 16px\' }}>Upgrade</button>\n}\n',
    'utf8'
  )

  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><body><button class="pill" style="border-radius:12px;padding:8px 16px">Upgrade</button></body></html>'
    )
  })
  await new Promise<void>((ok) => devServer.listen(0, '127.0.0.1', () => ok()))
  const devPort = (devServer.address() as { port: number }).port

  const bridgePort = 5399
  const child = spawn(
    process.execPath,
    [
      resolve('scripts/bridge.mjs'),
      work,
      '--port',
      String(bridgePort),
      '--url',
      `http://127.0.0.1:${devPort}`
    ],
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

    await page.goto(
      `/?bridge=${encodeURIComponent(info.url)}&token=${encodeURIComponent(info.token)}`
    )
    const tree = page.getByLabel('实时 DOM 图层树')
    await expect(tree).toContainText('button.pill · Upgrade', { timeout: 15000 })
    await tree.getByText('button.pill · Upgrade').click()

    const radiusInput = page.locator('.property').getByLabel('圆角')
    await radiusInput.fill('24px')
    await radiusInput.press('Enter')

    await page
      .locator('.property')
      .getByRole('button', { name: /查看并应用到本地源码/ })
      .click()
    await page.locator('.changeDialog').getByRole('button', { name: '应用到本地源码' }).click()
    await expect(page.locator('.toast')).toContainText('已通过本地桥接写回 1 个源码文件')

    const onDisk = await readFile(appPath, 'utf8')
    expect(onDisk).toContain('borderRadius: "24px"')
    expect(onDisk).toContain("padding: '8px 16px'")
  } finally {
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('BUG-02: patchBridgeCssSources updates direct parent rule instead of descendant or pseudo-class rules', () => {
  const css = `.card .label { color: red }\n.card:hover { color: orange }\n.card::before { color: yellow }\n.card { color: blue }\n`
  const res = patchBridgeCssSources(
    [{ path: 'src/app.css', text: css }],
    { tag: 'div', id: '', className: 'card' },
    'color',
    'green'
  )
  expect(res).toBeTruthy()
  expect(res!.before).toBe('blue')
  expect(res!.next).toContain('.card .label { color: red }')
  expect(res!.next).toContain('.card:hover { color: orange }')
  expect(res!.next).toContain('.card::before { color: yellow }')
  expect(res!.next).toContain('.card { color: green }')

  // Ambiguous duplicate rules should return undefined rather than mutating arbitrarily.
  const dup = `.card { color: blue }\n.card { color: purple }\n`
  expect(
    patchBridgeCssSources(
      [{ path: 'src/app.css', text: dup }],
      { tag: 'div', id: '', className: 'card' },
      'color',
      'green'
    )
  ).toBeUndefined()
})

test('BUG-01: bridge /write rejects creating a file when a file, empty file, or directory already exists at path', async () => {
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-bug01-bridge-'))
  await writeFile(join(work, 'existing.css'), 'existing on disk', 'utf8')
  await writeFile(join(work, 'empty.css'), '', 'utf8')
  await mkdir(join(work, 'sub'), { recursive: true })

  const child = spawn(process.execPath, [resolve('scripts/bridge.mjs'), work, '--port', '5398'], {
    stdio: ['ignore', 'pipe', 'pipe']
  })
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
    })

    for (const conflictPath of ['existing.css', 'empty.css', 'sub']) {
      const res = await fetch(info.url + '/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Frameleaf-Token': info.token },
        body: JSON.stringify({
          files: [{ path: conflictPath, expected: '', next: 'draft', created: true }]
        })
      })
      expect(res.status).toBe(409)
      const data = await res.json()
      expect(data.conflicts).toContain(conflictPath)
    }
    expect(await readFile(join(work, 'existing.css'), 'utf8')).toBe('existing on disk')
    expect(await readFile(join(work, 'empty.css'), 'utf8')).toBe('')

    // Updating an existing empty file with expected: '' succeeds.
    const okEmpty = await fetch(info.url + '/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Frameleaf-Token': info.token },
      body: JSON.stringify({
        files: [{ path: 'empty.css', expected: '', next: 'body { color: red; }' }]
      })
    })
    expect(okEmpty.status).toBe(200)
    expect(await readFile(join(work, 'empty.css'), 'utf8')).toBe('body { color: red; }')

    // Creating a genuinely missing file succeeds.
    const okNew = await fetch(info.url + '/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Frameleaf-Token': info.token },
      body: JSON.stringify({
        files: [{ path: 'brand-new.css', expected: '', next: '.ok {}', created: true }]
      })
    })
    expect(okNew.status).toBe(200)
    expect(await readFile(join(work, 'brand-new.css'), 'utf8')).toBe('.ok {}')
  } finally {
    child.kill('SIGTERM')
    await rm(work, { recursive: true, force: true })
  }
})

test('Bridge v1.1+: patches cn(...) base classes, edits layout select via grouped BridgeInspector, and prefers deterministic sourceFile match', async ({
  page
}) => {
  // Unit verification: deterministic sourceFile suffix match beats component name fallback.
  const files = [
    { path: 'src/components/ui/Button.tsx' },
    { path: 'src/features/checkout/Button.tsx' }
  ]
  expect(
    matchBridgeComponentFile(
      files,
      'Button',
      '/Users/dev/app/src/features/checkout/Button.tsx?t=123'
    )?.path
  ).toBe('src/features/checkout/Button.tsx')

  // Unit verification: never patch conditional branch literal inside cn(cond && "...").
  const unsafeProject: Project = {
    sources: [
      source('package.json', '{"dependencies":{"tailwindcss":"^4.0.0"}}'),
      source(
        'src/App.tsx',
        'export default function App() { return <button className={cn(active && "px-4 py-2 rounded-lg")}>Go</button> }'
      )
    ],
    assets: [],
    entry: 'src/App.tsx',
    active: 'src/App.tsx',
    width: 1440,
    height: 900
  }
  expect(
    patchBridgeTailwind(
      unsafeProject,
      { tag: 'button', className: 'px-4 py-2 rounded-lg', text: 'Go' },
      'border-radius',
      '24px'
    )
  ).toBeUndefined()

  // E2E verification: grouped BridgeInspector edits cn(...) radius + display select on live Dev Server.
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-bridge-cn-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({
      name: 'tw-cn-bridge',
      dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' }
    }),
    'utf8'
  )
  const appPath = join(work, 'src/App.tsx')
  await writeFile(
    appPath,
    'export default function App() {\n  const active = true\n  return <button className={cn("px-4 py-2 rounded-lg", active && "text-white")}>Ship</button>\n}\n',
    'utf8'
  )

  const devServer = createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><body><button class="px-4 py-2 rounded-lg text-white">Ship</button></body></html>'
    )
  })
  await new Promise<void>((ok) => devServer.listen(0, '127.0.0.1', () => ok()))
  const devPort = (devServer.address() as { port: number }).port

  const bridgePort = 5401
  const child = spawn(
    process.execPath,
    [
      resolve('scripts/bridge.mjs'),
      work,
      '--port',
      String(bridgePort),
      '--url',
      `http://127.0.0.1:${devPort}`
    ],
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

    await page.goto(
      `/?bridge=${encodeURIComponent(info.url)}&token=${encodeURIComponent(info.token)}`
    )
    const liveFrame = page.frameLocator('iframe.bridgeFrame')
    await expect(liveFrame.locator('button')).toHaveText('Ship', { timeout: 15000 })
    await liveFrame.locator('button').click()

    const radiusInput = page.locator('.property').getByLabel('圆角')
    await radiusInput.fill('24px')
    await radiusInput.press('Enter')

    const displaySelect = page.locator('.property').getByLabel('布局')
    await displaySelect.selectOption('flex')

    await page
      .locator('.property')
      .getByRole('button', { name: /查看并应用到本地源码/ })
      .click()
    await page.locator('.changeDialog').getByRole('button', { name: '应用到本地源码' }).click()
    await expect(page.locator('.toast')).toContainText('已通过本地桥接写回 1 个源码文件')

    const onDisk = await readFile(appPath, 'utf8')
    expect(onDisk).toContain('className={cn("px-4 py-2 rounded-3xl flex", active && "text-white")}')
  } finally {
    child.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})
