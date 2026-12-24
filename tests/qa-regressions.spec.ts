import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { createServer, request as httpRequest } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'

import { source, type Project } from '../src/web/project'
import { projectHistory } from '../src/web/history'
import {
  buildSelectiveTexts,
  createUnifiedPatch,
  rebaseHistoryAfterApply
} from '../src/web/deliver'
import { applyStyleEdits, type Fields } from '../src/web/styleSource'
import { tailwindPreviewCss } from '../src/web/tailwindSource'
import {
  matchBridgeComponentFile,
  patchBridgeInlineStyle,
  patchBridgeTailwind,
  patchBridgeText
} from '../src/web/bridgeClient'
import { patchBridgeCssSources } from '../src/web/bridgeCss'
import { findElementSpan } from '../src/web/elementOps'
import { importTree } from '../src/web/importTree'

test('P0-1 & P1-2 & P1-3 & P2-4: live bridge handles split UTF-8 chunks, POST proxy bodies, DOCTYPE injection, auth guards, and CLI arg order', async () => {
  // 1. CLI flag order (`--port 0 <dir>`) & dynamic port reporting
  const cliDir = await mkdtemp(join(tmpdir(), 'fl-qa-cli-'))
  try {
    const proc = spawn(process.execPath, [resolve('scripts/bridge.mjs'), '--port', '0', cliDir], {
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const info = await new Promise<{ url: string; project: string }>((ok, fail) => {
      let buf = ''
      proc.stdout.on('data', (d) => {
        buf += String(d)
        if (buf.includes('\n')) {
          proc.kill('SIGTERM')
          ok(JSON.parse(buf.split('\n')[0]))
        }
      })
      setTimeout(() => {
        proc.kill('SIGTERM')
        fail(Error('CLI bridge timeout'))
      }, 5000)
    })
    expect(info.project).toBe(cliDir.split('/').pop())
    expect(info.url).not.toMatch(/:0$/)
  } finally {
    await rm(cliDir, { recursive: true, force: true })
  }

  // 2. Live HTTP bridge server checks
  const work = await mkdtemp(join(tmpdir(), 'fl-qa-bridge-'))
  const vueFile = join(work, 'App.vue')
  await writeFile(vueFile, '<template><h1>初始标题</h1></template>\n', 'utf8')

  const upstream = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/echo') {
      const chunks: Buffer[] = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ body: Buffer.concat(chunks).toString('utf8') }))
      })
      return
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "frame-ancestors 'none'"
    })
    res.end('<!doctype html><html><body><h1>Headless Page</h1></body></html>')
  })
  await new Promise<void>((ok) => upstream.listen(0, '127.0.0.1', () => ok()))
  const upstreamPort = (upstream.address() as { port: number }).port

  const bridgeProc = spawn(
    process.execPath,
    [
      resolve('scripts/bridge.mjs'),
      work,
      '--port',
      '0',
      '--url',
      `http://127.0.0.1:${upstreamPort}`
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )

  try {
    const info = await new Promise<{ url: string; token: string }>((ok, fail) => {
      let buf = ''
      bridgeProc.stdout.on('data', (d) => {
        buf += String(d)
        if (buf.includes('\n')) ok(JSON.parse(buf.split('\n')[0]))
      })
      setTimeout(() => fail(Error('bridge startup timeout')), 6000)
    })

    // Unauthenticated /health hides filesystem root; /files requires X-Frameleaf-Token.
    const unauthHealth = await fetch(info.url + '/health').then((r) => r.json())
    expect(unauthHealth.ok).toBe(true)
    expect(unauthHealth.root).toBeUndefined()
    const unauthFiles = await fetch(info.url + '/files')
    expect(unauthFiles.status).toBe(401)
    const authedFiles = await fetch(info.url + '/files', {
      headers: { 'X-Frameleaf-Token': info.token }
    })
    expect(authedFiles.status).toBe(200)

    // Proxied HTML keeps <!doctype html> first (Standards Mode) and enforces loopback frame-ancestors CSP.
    const htmlRes = await fetch(info.url + '/')
    const htmlText = await htmlRes.text()
    expect(htmlText.startsWith('<!doctype html>')).toBe(true)
    expect(htmlText).toContain('<script src="/__frameleaf_overlay.js"></script>')
    expect(htmlRes.headers.get('content-security-policy')).toContain('frame-ancestors')

    // Proxied POST requests forward request body intact.
    const echoRes = await fetch(info.url + '/api/echo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save', count: 3 })
    }).then((r) => r.json())
    expect(echoRes.body).toBe('{"action":"save","count":3}')

    // Multi-byte UTF-8 character split mid-sequence across TCP chunks never corrupts source on disk.
    const expectedNext = '<template><h1>你好世界圆角按钮测试</h1></template>\n'
    const payload = Buffer.from(
      JSON.stringify({
        files: [
          {
            path: 'App.vue',
            expected: '<template><h1>初始标题</h1></template>\n',
            next: expectedNext
          }
        ]
      }),
      'utf8'
    )
    const splitIndex = payload.indexOf(Buffer.from('圆', 'utf8')) + 1
    const status = await new Promise<number>((ok, fail) => {
      const req = httpRequest(
        info.url + '/write',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Frameleaf-Token': info.token,
            'Transfer-Encoding': 'chunked'
          }
        },
        (res) => {
          res.resume()
          res.on('end', () => ok(res.statusCode ?? 0))
        }
      )
      req.on('error', fail)
      req.write(payload.subarray(0, splitIndex))
      setTimeout(() => req.end(payload.subarray(splitIndex)), 20)
    })
    expect(status).toBe(200)
    expect(await readFile(vueFile, 'utf8')).toBe(expectedNext)
  } finally {
    bridgeProc.kill('SIGTERM')
    upstream.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('P0-2 & P1-1: selective delivery coalesces bridged skipped ranges without wrong-rule mutation and rebases history after partial writeback', () => {
  // 1. Coalescing bridged skipped spans must never misapply a later kept edit to an earlier rule.
  const baseSilent =
    '.a { color: red; }\n.b { color: blue; }\n.c1 { width: 10px; }\n.c2 { width: 10px; }\n'
  const proj: Project = {
    sources: [source('s.css', baseSilent)],
    assets: [],
    entry: 's.css',
    active: 's.css',
    width: 1280,
    height: 800
  }
  const f = proj.sources[0]
  const hist = projectHistory(proj)
  hist.write(f, f.text.replace('color: red;', 'r'), {
    target: '.a',
    label: '颜色',
    before: 'red',
    after: 'r'
  })
  hist.write(f, f.text.replace('color: blue;', 'b'), {
    target: '.b',
    label: '颜色',
    before: 'blue',
    after: 'b'
  })
  const beforeC1 = f.text.indexOf('.c1')
  hist.write(f, '/* ' + 'X'.repeat(beforeC1 + 21 - 6) + ' */' + f.text.slice(beforeC1), {
    target: 'header',
    label: '注释',
    before: '.a/.b',
    after: 'comment'
  })
  const c2Idx = f.text.lastIndexOf('10px')
  hist.write(f, f.text.slice(0, c2Idx) + '99px' + f.text.slice(c2Idx + 4), {
    target: '.c2',
    label: '宽度',
    before: '10px',
    after: '99px'
  })

  const res = buildSelectiveTexts(proj, hist.past, new Set([0, 1, 2]))
  expect(res.conflicts).toEqual([])
  expect(res.texts.get('s.css')).toBe(
    '.a { color: red; }\n.b { color: blue; }\n.c1 { width: 10px; }\n.c2 { width: 99px; }\n'
  )

  // 2. Partial selective writeback rebases `past` so the second delivery never reverts the first.
  const base2 = '.a { width: 10px; }\n.b { height: 10px; }\n'
  const proj2: Project = {
    sources: [source('style.css', base2)],
    assets: [],
    entry: 'style.css',
    active: 'style.css',
    width: 1280,
    height: 800
  }
  const f2 = proj2.sources[0]
  const hist2 = projectHistory(proj2)
  hist2.write(f2, '.a { width: 200px; }\n.b { height: 10px; }\n', {
    target: '.a',
    label: '宽度',
    before: '10px',
    after: '200px'
  })
  hist2.write(f2, '.a { width: 200px; }\n.b { height: 30px; }\n', {
    target: '.b',
    label: '高度',
    before: '10px',
    after: '30px'
  })

  // Round 1: Exclude Edit 0 (.a width), apply Edit 1 (.b height) to baseline, and rebase history.
  const excluded1 = new Set([0])
  const round1 = buildSelectiveTexts(proj2, hist2.past, excluded1)
  expect(round1.texts.get('style.css')).toBe('.a { width: 10px; }\n.b { height: 30px; }\n')
  f2.original = round1.texts.get('style.css')!
  rebaseHistoryAfterApply(proj2, hist2.past, hist2.future, excluded1)

  expect(hist2.past).toHaveLength(1)
  expect(hist2.past[0].note?.target).toBe('.a')

  // Round 2: Deliver the remaining Edit 0 — must keep `.b { height: 30px; }` intact!
  const round2 = buildSelectiveTexts(proj2, hist2.past, new Set())
  const patch2 = createUnifiedPatch(proj2, round2.texts)
  expect(patch2).toContain('-.a { width: 10px; }')
  expect(patch2).toContain('+.a { width: 200px; }')
  expect(patch2).not.toContain('-.b { height: 30px; }')
})

test('P0-3 & P1-4..P1-6 & P2-1..P2-3: multi-edit Tailwind class preservation, Bridge normalization/escaping, palette/font-size, ZIP filter, and TSX generic span', async () => {
  const emptyField = { css: '', computed: '', matches: 1, shared: false }
  const fields = Object.fromEntries(
    [
      'width',
      'height',
      'border-radius',
      'opacity',
      'background-color',
      'color',
      'font-size',
      'font-weight',
      'line-height',
      'letter-spacing',
      'text-align',
      'display',
      'position',
      'top',
      'left',
      'flex-direction',
      'justify-content',
      'align-items',
      'gap',
      'padding',
      'margin',
      'grid-template-columns',
      'border',
      'box-shadow'
    ].map((k) => [k, emptyField])
  ) as unknown as Fields

  // P0-3: applyStyleEdits with 3+ Tailwind properties updates class/className in-place without wiping it.
  for (const [fileName, attrName, html] of [
    ['index.html', 'class', '<div class="p-4 bg-white">Card</div>'],
    ['App.tsx', 'className', '<div className="p-4 bg-white">Card</div>']
  ] as const) {
    const proj: Project = {
      sources: [
        source('package.json', '{"dependencies":{"tailwindcss":"^4.0.0"}}'),
        source(fileName, html)
      ],
      assets: [],
      entry: fileName,
      active: fileName,
      width: 1280,
      height: 800,
      ...(fileName.endsWith('.tsx') ? { react: { main: '', root: '', component: '' } } : {})
    }
    const attrStr = `${attrName}="p-4 bg-white"`
    const attrFrom = html.indexOf(attrStr)
    const out = applyStyleEdits(
      proj,
      {
        id: '0',
        path: fileName,
        tag: 'div',
        name: '.p-4',
        depth: 0,
        from: 0,
        to: html.indexOf('>') + 1,
        line: 1,
        classAttr: {
          from: attrFrom,
          to: attrFrom + attrStr.length,
          value: 'p-4 bg-white',
          attr: attrName
        }
      },
      [
        ['display', 'flex'],
        ['justify-content', 'center'],
        ['align-items', 'center']
      ],
      fields,
      'auto'
    )
    expect(out[0]?.text).toBe(
      `<div ${attrName}="p-4 bg-white flex justify-center items-center">Card</div>`
    )
  }

  // P1-4, P1-5, P1-6: Bridge unitless normalization, single quotes, JSX/HTML text escaping, and RegExp safety.
  const bridgeProj: Project = {
    sources: [
      source('package.json', '{"dependencies":{"tailwindcss":"^4.0.0"}}'),
      source(
        'src/pages/[id].vue',
        "<template><button class='px-4 rounded-lg'>Save</button></template>\n"
      ),
      source(
        'src/App.tsx',
        'export default function App() {\n  return <div className="box" style={{ borderRadius: 12 }}>Buy</div>\n}\n'
      )
    ],
    assets: [],
    entry: 'src/App.tsx',
    active: 'src/App.tsx',
    width: 1280,
    height: 800,
    react: { main: '', root: '', component: '' }
  }

  expect(matchBridgeComponentFile(bridgeProj.sources, '[id]')?.path).toBe('src/pages/[id].vue')
  expect(matchBridgeComponentFile(bridgeProj.sources, 'Memo(Broken[')).toBeUndefined()

  const sqTw = patchBridgeTailwind(
    bridgeProj,
    { tag: 'button', className: 'px-4 rounded-lg', text: 'Save' },
    'border-radius',
    '24',
    'src/pages/[id].vue'
  )
  expect(sqTw?.next).toContain("class='px-4 rounded-3xl'")

  const jsxInline = patchBridgeInlineStyle(
    bridgeProj,
    { tag: 'div', className: 'box', text: 'Buy' },
    'border-radius',
    '24',
    'src/App.tsx'
  )
  expect(jsxInline?.after).toBe('style={{ borderRadius: "24px" }}')

  const cssNorm = patchBridgeCssSources(
    [{ path: 'a.css', text: '.btn { border-radius: 12px !important; }\n' }],
    { tag: 'button', id: '', className: 'btn' },
    'border-radius',
    '24 !important'
  )
  expect(cssNorm?.next.trim()).toBe('.btn { border-radius: 24px !important; }')
  expect(
    patchBridgeCssSources(
      [{ path: 'a.css', text: '.btn { border-radius: 12px; }\n' }],
      { tag: 'button', id: '', className: 'btn' },
      'border-radius',
      '16px /*'
    )
  ).toBeUndefined()

  const escapedJsxText = patchBridgeText(
    bridgeProj,
    { tag: 'div', className: 'box', text: 'Buy' },
    'Buy <now> & {save}',
    'src/App.tsx'
  )
  expect(escapedJsxText?.next).toContain('>Buy &lt;now&gt; &amp; &#123;save&#125;</div>')

  // P2-1: Tailwind preview CSS resolves full color palette and arbitrary non-digit font sizes.
  const twCss = tailwindPreviewCss({
    sources: [
      source('package.json', '{"dependencies":{"tailwindcss":"^4.0.0"}}'),
      source(
        'index.html',
        '<h1 class="text-[.875rem] text-[clamp(1rem,_2vw,_2rem)] bg-sky-500 text-red-500">Hi</h1>'
      )
    ],
    assets: [],
    entry: 'index.html',
    active: 'index.html',
    width: 1280,
    height: 800
  })
  expect(twCss).toContain('font-size: .875rem')
  expect(twCss).toContain('font-size: clamp(1rem, 2vw, 2rem)')
  expect(twCss).not.toContain('color: .875rem')
  expect(twCss).toContain('#0ea5e9')
  expect(twCss).toContain('#ef4444')

  // P2-2: ZIP import ignores ':' inside skipped .git/node_modules directories and normalizes Windows '\'.
  const gitColonZip = new File(
    [
      new Uint8Array(
        zipSync({
          'app/index.html': strToU8('<!doctype html><h1>OK</h1>'),
          'app/.git/logs/refs/stash:0': strToU8('git log')
        })
      )
    ],
    'git.zip',
    { type: 'application/zip' }
  )
  const imported1 = await importTree([gitColonZip])
  expect(imported1.map((i) => i.path)).toEqual(['index.html'])

  const winZip = new File(
    [new Uint8Array(zipSync({ 'app\\src\\App.tsx': strToU8('export default () => <div/>') }))],
    'win.zip',
    { type: 'application/zip' }
  )
  const imported2 = await importTree([winZip])
  expect(imported2.map((i) => i.path)).toEqual(['src/App.tsx'])

  // P2-3: elementOps findElementSpan handles TSX generic self-closing components inside lowercase HTML tag.
  const tsx = '<header><Header<ItemProps> /><span>Title</span></header><header>Next</header>'
  const span = findElementSpan(tsx, { tag: 'header', from: 0, to: 8 })
  expect(span && tsx.slice(span.start, span.end)).toBe(
    '<header><Header<ItemProps> /><span>Title</span></header>'
  )
})

test('E2E: Bridge Inspector normalizes unitless numeric input ("24" -> rounded-3xl) and second partial writeback preserves first writeback', async ({
  page
}) => {
  const work = await mkdtemp(join(tmpdir(), 'fl-qa-e2e-bridge-'))
  await mkdir(join(work, 'src'), { recursive: true })
  await writeFile(
    join(work, 'package.json'),
    JSON.stringify({ name: 'tw-qa', dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' } }),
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

  const bridgeProc = spawn(
    process.execPath,
    [resolve('scripts/bridge.mjs'), '--port', '0', '--url', `http://127.0.0.1:${devPort}`, work],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )

  try {
    const info = await new Promise<{ url: string; token: string }>((ok, fail) => {
      let buf = ''
      bridgeProc.stdout.on('data', (d) => {
        buf += String(d)
        if (buf.includes('\n')) ok(JSON.parse(buf.split('\n')[0]))
      })
      setTimeout(() => fail(Error('bridge timeout')), 6000)
    })

    await page.goto(
      `/?bridge=${encodeURIComponent(info.url)}&token=${encodeURIComponent(info.token)}`
    )
    const liveFrame = page.frameLocator('iframe.bridgeFrame')
    await expect(liveFrame.locator('button')).toHaveText('Launch', { timeout: 15000 })
    await liveFrame.locator('button').click()

    // Edit 1: enter unitless "24" (tutorial style!) -> must normalize to 24px -> rounded-3xl (NOT rounded-[24])!
    const radiusInput = page.locator('.property').getByLabel('圆角')
    await radiusInput.fill('24')
    await radiusInput.press('Enter')

    // Edit 2: change text Launch -> Ship
    const textInput = page.locator('.property').getByLabel('文本内容')
    await textInput.fill('Ship')
    await textInput.press('Enter')

    // Round 1 partial writeback: uncheck Edit 1 (radius), apply ONLY Edit 2 (text) to disk.
    await page
      .locator('.property')
      .getByRole('button', { name: /查看并应用到本地源码/ })
      .click()
    const dlg = page.locator('.changeDialog')
    const checks = dlg.locator('.stepCheck input[type="checkbox"]')
    await expect(checks).toHaveCount(2)
    await checks.first().uncheck()
    await dlg.getByRole('button', { name: '应用到本地源码' }).click()
    await expect(page.locator('.toast')).toContainText('已通过本地桥接写回 1 个源码文件')

    const afterRound1 = await readFile(appPath, 'utf8')
    expect(afterRound1).toContain('rounded-lg')
    expect(afterRound1).toContain('>Ship</button>')

    // Round 2 writeback: reopen ChangesDialog — only the 1 remaining edit (radius) should remain,
    // and applying it must preserve `>Ship</button>` while updating `rounded-lg` -> `rounded-3xl`!
    await page.locator('.statusbar').getByText('1 项变更').click()
    await expect(dlg.locator('.stepCheck input[type="checkbox"]')).toHaveCount(1)
    await dlg.getByRole('button', { name: '应用到本地源码' }).click()
    await expect(page.locator('.toast')).toContainText('已通过本地桥接写回 1 个源码文件')

    const afterRound2 = await readFile(appPath, 'utf8')
    expect(afterRound2).toContain('className="px-4 py-2 rounded-3xl bg-sky-500"')
    expect(afterRound2).toContain('>Ship</button>')
  } finally {
    bridgeProc.kill('SIGTERM')
    devServer.close()
    await rm(work, { recursive: true, force: true })
  }
})
