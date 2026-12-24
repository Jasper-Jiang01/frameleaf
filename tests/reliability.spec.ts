import { test, expect, type Page } from '@playwright/test'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { threeWayMerge, applyProjectSync, planProjectSync } from '../src/web/mergeProject'
import { buildSelectiveTexts, createDeliverySummary, createUnifiedPatch } from '../src/web/deliver'
import {
  applyChangesToLocalDir,
  type FsDirectoryHandle,
  type FsFileHandle
} from '../src/web/localDir'
import type { Project, Source } from '../src/web/project'
import { projectHistory } from '../src/web/history'

const source = (path: string, text: string, created?: boolean): Source =>
  created ? { path, text, original: text, created: true } : { path, text, original: text }

const paper = (p: Page) => p.frameLocator('.livePaper iframe')
const field = (p: Page, name: string) => p.locator('.property [data-property="' + name + '"]')

test('P0-1: threeWayMerge flags conflict when insertion touches replacement instead of duplicating lines', () => {
  const base = '<main>\n  <button>Buy</button>\n</main>\n'
  const draft = '<main>\n  <h1>New</h1>\n  <button>Buy</button>\n</main>\n'
  const incoming = '<main>\n  <button>Pay</button>\n</main>\n'

  const res = threeWayMerge('index.html', base, draft, incoming)
  expect(res.status).toBe('conflict')
  expect(res.conflicts).toHaveLength(1)
  // Default safe choice ('incoming') must never duplicate the old Buy button.
  expect(res.merged).toBe(incoming)
  expect(res.merged).not.toContain('Buy')

  const pickDraft = threeWayMerge('index.html', base, draft, incoming, {
    [res.conflicts[0].id]: 'draft'
  })
  expect(pickDraft.merged).toBe(draft)
})

test('P1-1 & P1-3: selective patch preserves pre-session draft edits and formats new files for git apply', async () => {
  const file = source('style.css', 'a { color: red; }\nb { gap: 8px; }\n')
  // Simulate a restored draft that already had `color: red` -> `color: blue` saved in an earlier session.
  file.text = 'a { color: blue; }\nb { gap: 8px; }\n'
  const newFile = source('extra.css', '', true)
  newFile.text = '.badge { border-radius: 8px; }\n'
  const existingEmpty = source('empty.css', '')
  existingEmpty.text = 'body { margin: 0; }\n'

  const project: Project = {
    sources: [file, newFile, existingEmpty],
    assets: [],
    entry: 'style.css',
    active: 'style.css',
    width: 800,
    height: 600
  }
  const { past, write } = projectHistory(project)
  // Session edit 0: change gap 8px -> 16px
  write(file, file.text.replace('gap: 8px', 'gap: 16px'))
  // Session edit 1: change color blue -> green (we will exclude this one!)
  write(file, file.text.replace('color: blue', 'color: green'))

  const sel = buildSelectiveTexts(project, past, new Set([1]))
  expect(sel.conflicts).toEqual([])
  // Pre-session edit `color: blue` AND kept session edit `gap: 16px` must BOTH be preserved.
  expect(sel.texts.get('style.css')).toBe('a { color: blue; }\nb { gap: 16px; }\n')

  const patch = createUnifiedPatch(project, sel.texts)
  expect(patch).toContain('new file mode 100644')
  expect(patch).toContain('--- /dev/null')
  expect(patch).toContain('+++ b/extra.css')
  // Existing empty baseline file must NOT be treated as a new file!
  expect(patch).toContain('diff --git a/empty.css b/empty.css\n--- a/empty.css')

  const work = await mkdtemp(join(tmpdir(), 'frameleaf-newfile-patch-'))
  try {
    await writeFile(join(work, 'style.css'), file.original, 'utf8')
    await writeFile(join(work, 'empty.css'), '', 'utf8')
    const patchPath = join(work, 'changes.patch')
    await writeFile(patchPath, patch, 'utf8')
    execFileSync('git', ['apply', '--check', patchPath], { cwd: work })
    execFileSync('git', ['apply', patchPath], { cwd: work })
    expect(await readFile(join(work, 'style.css'), 'utf8')).toBe(
      'a { color: blue; }\nb { gap: 16px; }\n'
    )
    expect(await readFile(join(work, 'extra.css'), 'utf8')).toBe('.badge { border-radius: 8px; }\n')
    expect(await readFile(join(work, 'empty.css'), 'utf8')).toBe('body { margin: 0; }\n')
  } finally {
    await rm(work, { recursive: true, force: true })
  }
})

test('P1-2: applyProjectSync updates same-path binary assets with newer bytes', () => {
  const current: Project = {
    sources: [source('index.html', '<img src="logo.svg">')],
    assets: [{ path: 'logo.svg', bytes: strToU8('<svg>old</svg>') }],
    entry: 'index.html',
    active: 'index.html',
    width: 800,
    height: 600
  }
  const incoming: Project = {
    sources: [source('index.html', '<img src="logo.svg">')],
    assets: [{ path: 'logo.svg', bytes: strToU8('<svg>new-v2</svg>') }],
    entry: 'index.html',
    active: 'index.html',
    width: 800,
    height: 600
  }
  applyProjectSync(current, incoming, {})
  expect(current.assets).toHaveLength(1)
  expect(strFromU8(current.assets[0].bytes)).toBe('<svg>new-v2</svg>')
})

test('P0-2: SE corner drag updates both width and height cleanly without corrupting CSS offsets', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const html =
    '<!doctype html><html><head><link rel="stylesheet" href="s.css"></head><body><button>Go</button></body></html>'
  const css = 'button { width: 90px; height: 40px; }\n'
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      { name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) },
      { name: 's.css', mimeType: 'text/css', buffer: Buffer.from(css) }
    ])
  await page.locator('.modebar').getByText('分屏').click()

  const btn = paper(page).locator('button')
  await expect(btn).toHaveCSS('width', '90px')
  await expect(btn).toHaveCSS('height', '40px')
  await btn.click()

  const handle = page.locator('[data-handle="se"]')
  await expect(handle).toBeVisible()
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 5 })
  await page.mouse.up()

  const dl = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const files = unzipSync(await readFile(await (await dl).path()))
  const outCss = strFromU8(files['s.css'])
  expect(outCss).toMatch(/^button \{ width: \d+px; height: \d+px; \}\n$/)
  expect(outCss).not.toContain('pxx')

  // Single undo restores original width & height together.
  await page.getByTitle('撤销代码修改').click()
  await expect(btn).toHaveCSS('width', '90px')
  await expect(btn).toHaveCSS('height', '40px')
})

test('P0-3 & P0-4: React numeric style preserves px units, dynamic style blocks duplicate attrs, and isolate blocks text edits', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })

  const appSrc = `export default function App() {
  const dyn = { color: 'white' }
  return (
    <main>
      <button className="num" style={{ width: 120, height: 44 }}>Numeric</button>
      <button className="dyn" style={dyn}>Dynamic</button>
      {[1, 2].map((n) => (
        <button key={n} className="rep">Repeat</button>
      ))}
    </main>
  )
}
`
  const archive = Buffer.from(
    zipSync({
      'package.json': strToU8(
        JSON.stringify({ name: 'react-safety', dependencies: { react: '^19.0.0' } })
      ),
      'index.html': strToU8(
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      ),
      'src/main.tsx': strToU8(
        "import { createRoot } from 'react-dom/client'\nimport App from './App'\ncreateRoot(document.getElementById('root')!).render(<App />)\n"
      ),
      'src/App.tsx': strToU8(appSrc)
    })
  )

  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'react-safety.zip', mimeType: 'application/zip', buffer: archive })
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  // 1) Numeric JSX style: width: 120, height: 44 must remain valid pixel lengths when editing border-radius.
  const numBtn = paper(page).locator('button.num')
  await expect(numBtn).toHaveCSS('width', '120px')
  await numBtn.click()
  await field(page, 'border-radius').fill('16')
  await field(page, 'border-radius').press('Enter')
  await expect(numBtn).toHaveCSS('width', '120px')
  await expect(numBtn).toHaveCSS('height', '44px')
  await expect(numBtn).toHaveCSS('border-radius', '16px')

  // 2) Dynamic style={dyn}: must block inline write instead of inserting a duplicate style attribute.
  const dynBtn = paper(page).locator('button.dyn')
  await dynBtn.click()
  await field(page, 'border-radius').fill('20')
  await field(page, 'border-radius').press('Enter')
  await expect(page.locator('.toast')).toContainText('动态样式绑定')

  // 3) Isolate guard on repeated template: text edit must ALSO be blocked!
  const repBtn = paper(page).locator('button.rep').first()
  await repBtn.click()
  await page.locator('.property').getByText('仅此实例', { exact: true }).click()
  const textInput = page.locator('.property').getByLabel('文本内容')
  await textInput.fill('Changed')
  await textInput.press('Enter')
  await expect(paper(page).locator('button.rep').first()).toHaveText('Repeat')
  await expect(paper(page).locator('button.rep').nth(1)).toHaveText('Repeat')

  // Verify exported App.tsx has clean numeric px units, single style attr on dyn, and untouched Repeat text.
  const dl = page.waitForEvent('download')
  await page.getByTitle('下载 React 工程 ZIP').click()
  const out = strFromU8(unzipSync(await readFile(await (await dl).path()))['src/App.tsx'])
  expect(out).toContain('width: 120')
  expect(out).toContain('height: 44')
  expect(out).toContain('borderRadius: "16px"')
  expect(out).toContain('<button className="dyn" style={dyn}>Dynamic</button>')
  expect(out).toContain('>Repeat</button>')
})

test('review-v1.0.1 P0-2 & P2-1: selective patch transforms skipped coordinates across earlier length changes and matches summary', async () => {
  const file = source('site.css', 'main{display:flex;width:100px;gap:2px;height:30px}\n')
  const project: Project = {
    sources: [file],
    assets: [],
    entry: 'site.css',
    active: 'site.css',
    width: 800,
    height: 600
  }
  const { past, write } = projectHistory(project)
  // 1) height: 30px -> 330px
  write(file, file.text.replace('height:30px', 'height:330px'))
  // 2) width: 100px -> calc(100% - 20px)
  write(file, file.text.replace('width:100px', 'width:calc(100% - 20px)'))
  // 3) gap: 2px -> 20px
  write(file, file.text.replace('gap:2px', 'gap:20px'))

  // Uncheck step 0 (height) only!
  const sel = buildSelectiveTexts(project, past, new Set([0]))
  expect(sel.conflicts).toEqual([])
  expect(sel.texts.get('site.css')).toBe(
    'main{display:flex;width:calc(100% - 20px);gap:20px;height:30px}\n'
  )

  const patch = createUnifiedPatch(project, sel.texts)
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-p0-2-'))
  try {
    await writeFile(join(work, 'site.css'), file.original, 'utf8')
    const p = join(work, 'out.patch')
    await writeFile(p, patch, 'utf8')
    execFileSync('git', ['apply', '--check', p], { cwd: work })
    execFileSync('git', ['apply', p], { cwd: work })
    expect(await readFile(join(work, 'site.css'), 'utf8')).toBe(
      'main{display:flex;width:calc(100% - 20px);gap:20px;height:30px}\n'
    )
  } finally {
    await rm(work, { recursive: true, force: true })
  }

  // P2-1: unchecking all edits must exclude the file from both patch and delivery summary.
  const none = createDeliverySummary(project, past, new Set([0, 1, 2]))
  expect(none).not.toContain('site.css')
})

test('review-v1.0.1 P0-1 & P0-3: React SE drag updates width/height without duplicate keys, and radius edit preserves aspectRatio, gridColumn, and Data URL', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })

  const appSrc = `export default function App() {
  return (
    <main>
      <button className="drag" style={{ width: 90, height: 40 }}>Buy</button>
      <div
        className="card"
        style={{
          width: 120,
          aspectRatio: 2,
          gridColumn: 3,
          backgroundImage: "url(data:image/gif;base64,AAAA)"
        }}
      >
        Card
      </div>
    </main>
  )
}
`
  const archive = Buffer.from(
    zipSync({
      'package.json': strToU8(
        JSON.stringify({ name: 'jsx-exact', dependencies: { react: '^19.0.0' } })
      ),
      'index.html': strToU8(
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      ),
      'src/main.tsx': strToU8(
        "import { createRoot } from 'react-dom/client'\nimport App from './App'\ncreateRoot(document.getElementById('root')!).render(<App />)\n"
      ),
      'src/App.tsx': strToU8(appSrc)
    })
  )

  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'jsx-exact.zip', mimeType: 'application/zip', buffer: archive })
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  // P0-1: drag SE corner twice on <button style={{ width: 90, height: 40 }}>
  const dragBtn = paper(page).locator('button.drag')
  await dragBtn.click()
  const handle = page.locator('[data-handle="se"]')
  const box1 = (await handle.boundingBox())!
  await page.mouse.move(box1.x + box1.width / 2, box1.y + box1.height / 2)
  await page.mouse.down()
  await page.mouse.move(box1.x + box1.width / 2 + 30, box1.y + box1.height / 2 + 20, { steps: 4 })
  await page.mouse.up()

  await expect(dragBtn).not.toHaveCSS('width', '90px')
  const wAfter = await dragBtn.evaluate((el) => parseFloat(getComputedStyle(el).width))
  const hAfter = await dragBtn.evaluate((el) => parseFloat(getComputedStyle(el).height))
  expect(wAfter).toBeGreaterThan(95)
  expect(hAfter).toBeGreaterThan(45)

  // P0-3: edit ONLY border-radius on .card and verify untouched members stay verbatim.
  await paper(page).locator('div.card').click()
  await field(page, 'border-radius').fill('16')
  await field(page, 'border-radius').press('Enter')

  const dl = page.waitForEvent('download')
  await page.getByTitle('下载 React 工程 ZIP').click()
  const out = strFromU8(unzipSync(await readFile(await (await dl).path()))['src/App.tsx'])

  // P0-1: no duplicate width/height keys!
  const dragLine = out.split('\n').find((l) => l.includes('className="drag"'))!
  expect(dragLine.match(/\bwidth:/g)).toHaveLength(1)
  expect(dragLine.match(/\bheight:/g)).toHaveLength(1)

  // P0-3: untouched numeric props and Data URL preserved verbatim!
  expect(out).toContain('width: 120,')
  expect(out).toContain('aspectRatio: 2,')
  expect(out).toContain('gridColumn: 3,')
  expect(out).toContain('backgroundImage: "url(data:image/gif;base64,AAAA)",')
  expect(out).toContain('borderRadius: "16px"')
})

test('review-v1.0.1 P1-1 & P1-4: cross-file SE drag updates both a.css & b.css with single undo, and full sync removes deleted files', async ({
  page
}) => {
  // P1-4 unit check: full archive without old.css removes it cleanly.
  const current: Project = {
    sources: [source('index.html', '<main/>'), source('old.css', '.old{}')],
    assets: [],
    entry: 'index.html',
    active: 'index.html',
    width: 800,
    height: 600
  }
  const incoming: Project = {
    sources: [source('index.html', '<main/>')],
    assets: [],
    entry: 'index.html',
    active: 'index.html',
    width: 800,
    height: 600
  }
  const plan = planProjectSync(current, incoming)
  expect(plan.deletedCount).toBe(1)
  applyProjectSync(current, incoming, {})
  expect(current.sources.map((s) => s.path)).toEqual(['index.html'])

  // P1-1 E2E check: width in a.css, height in b.css, single SE drag updates both & single undo reverts both!
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const html =
    '<!doctype html><html><head><link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css"></head><body><button>Cross</button></body></html>'
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      { name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) },
      { name: 'a.css', mimeType: 'text/css', buffer: Buffer.from('button { width: 90px; }\n') },
      { name: 'b.css', mimeType: 'text/css', buffer: Buffer.from('button { height: 40px; }\n') }
    ])
  await page.locator('.modebar').getByText('分屏').click()

  const btn = paper(page).locator('button')
  await expect(btn).toHaveCSS('width', '90px')
  await expect(btn).toHaveCSS('height', '40px')
  await btn.click()

  const handle = page.locator('[data-handle="se"]')
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 25, { steps: 5 })
  await page.mouse.up()

  const w2 = await btn.evaluate((el) => parseFloat(getComputedStyle(el).width))
  const h2 = await btn.evaluate((el) => parseFloat(getComputedStyle(el).height))
  expect(w2).toBeGreaterThan(95)
  expect(h2).toBeGreaterThan(45)

  // Single undo reverts BOTH a.css and b.css!
  await page.getByTitle('撤销代码修改').click()
  await expect(btn).toHaveCSS('width', '90px')
  await expect(btn).toHaveCSS('height', '40px')
})

test('audit: HTML inline double SE drag deduplicates declarations, and live asset sync updates canvas naturalWidth without reopening', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const svg100 =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="#12634e"/></svg>'
  const svg200 =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="50"><rect width="200" height="50" fill="#087e72"/></svg>'
  const html =
    '<!doctype html><html><body><img src="logo.svg"><button style="width:90px;height:40px;color:navy">Go</button></body></html>'

  const v1Zip = Buffer.from(
    zipSync({
      'index.html': strToU8(html),
      'old.css': strToU8('.unused { color: red; }\n'),
      'logo.svg': strToU8(svg100)
    })
  )
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'site-v1.zip', mimeType: 'application/zip', buffer: v1Zip })
  await page.locator('.modebar').getByText('分屏').click()

  // Verify initial logo.svg naturalWidth is 100.
  await expect
    .poll(() =>
      paper(page)
        .locator('img')
        .evaluate((e) => (e as HTMLImageElement).naturalWidth)
    )
    .toBe(100)

  // Drag HTML inline-styled button SE corner twice and verify zero duplicate width/height declarations.
  const btn = paper(page).locator('button')
  await btn.click()
  const handle = page.locator('[data-handle="se"]')
  for (let pass = 0; pass < 2; pass++) {
    const box = (await handle.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 12, { steps: 4 })
    await page.mouse.up()
  }

  // Open old.css tab so it is active, then sync v2 ZIP that DELETES old.css AND updates logo.svg to width 200!
  await page.locator('.fileTabs').getByText('old.css').click()
  const v2Zip = Buffer.from(
    zipSync({
      'index.html': strToU8(html),
      'logo.svg': strToU8(svg200)
    })
  )
  await page
    .locator('.bottomControl input[type=file]')
    .setInputFiles({ name: 'site-v2.zip', mimeType: 'application/zip', buffer: v2Zip })
  const syncDialog = page.getByRole('dialog', { name: '同步新版工程' })
  await expect(syncDialog).toBeVisible()
  await expect(syncDialog).toContainText('删除 1 个')
  await syncDialog.getByText('确认合并到最新基线').click()

  // Studio must NOT crash when active file old.css was deleted, AND canvas image must update to naturalWidth 200!
  await expect
    .poll(() =>
      paper(page)
        .locator('img')
        .evaluate((e) => (e as HTMLImageElement).naturalWidth)
    )
    .toBe(200)

  const dl = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const outFiles = unzipSync(await readFile(await (await dl).path()))
  expect(outFiles['old.css']).toBeUndefined()
  const outHtml = strFromU8(outFiles['index.html'])
  const styleAttr = outHtml.match(/style="([^"]+)"/)?.[1] ?? ''
  expect(styleAttr.match(/\bwidth\s*:/g)).toHaveLength(1)
  expect(styleAttr.match(/\bheight\s*:/g)).toHaveLength(1)
  expect(styleAttr).toContain('color')
})

test('audit: Tailwind replaces full color families (bg-sky-500) and directional padding (px-4 py-3) cleanly', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })

  const src = `export default function App() {
  return <button className="px-4 py-3 rounded-lg bg-sky-500 text-slate-900">Action</button>
}
`
  const archive = Buffer.from(
    zipSync({
      'package.json': strToU8(
        JSON.stringify({
          name: 'tw-audit',
          dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' }
        })
      ),
      'index.html': strToU8(
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      ),
      'src/index.css': strToU8('@import "tailwindcss";\n@import "tw-animate-css";\n'),
      'src/main.tsx': strToU8(
        "import { createRoot } from 'react-dom/client'\nimport App from './App'\nimport './index.css'\ncreateRoot(document.getElementById('root')!).render(<App />)\n"
      ),
      'src/App.tsx': strToU8(src)
    })
  )

  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'tw-audit.zip', mimeType: 'application/zip', buffer: archive })
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  const button = paper(page).locator('button')
  await button.click()
  await field(page, 'background-color').fill('#087e72')
  await field(page, 'background-color').press('Enter')
  await expect(button).toHaveCSS('background-color', 'rgb(8, 126, 114)')
  await field(page, 'padding').fill('24')
  await field(page, 'padding').press('Enter')
  await expect(button).toHaveCSS('padding', '24px')

  const dl = page.waitForEvent('download')
  await page.getByTitle('下载 React 工程 ZIP').click()
  const out = strFromU8(unzipSync(await readFile(await (await dl).path()))['src/App.tsx'])
  expect(out).not.toContain('bg-sky-500')
  expect(out).toContain('bg-[#087e72]')
  expect(out).not.toContain('px-4')
  expect(out).not.toContain('py-3')
  expect(out).toContain('p-6')
})

test('P0-sync-1: CSS-only partial sync does not synthesize index.html or delete sibling files and assets, and full sync lists deleted paths', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const html =
    '<!doctype html><html><head><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="extra.css"></head><body><img src="logo.svg"><button class="cta">Go</button></body></html>'
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"></svg>'
  const v1Zip = Buffer.from(
    zipSync({
      'index.html': strToU8(html),
      'style.css': strToU8('.cta { color: navy; }\n'),
      'extra.css': strToU8('.note { opacity: 0.8; }\n'),
      'logo.svg': strToU8(svg)
    })
  )

  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'site-v1.zip', mimeType: 'application/zip', buffer: v1Zip })
  await page.locator('.modebar').getByText('分屏').click()

  // Sync a partial CSS-only ZIP (only style.css updated).
  const partialCssZip = Buffer.from(
    zipSync({
      'style.css': strToU8('.cta { color: teal; }\n')
    })
  )
  await page
    .locator('.bottomControl input[type=file]')
    .setInputFiles({ name: 'style-only.zip', mimeType: 'application/zip', buffer: partialCssZip })

  const syncDialog = page.getByRole('dialog', { name: '同步新版工程' })
  await expect(syncDialog).toBeVisible()
  await expect(syncDialog).toContainText('删除 0 个')
  await expect(syncDialog).toContainText('0 处冲突')
  await syncDialog.getByText('确认合并到最新基线').click()
  await expect(syncDialog).toBeHidden()

  // Verify index.html, extra.css, and logo.svg all survived untouched, while style.css updated.
  const dl = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const afterPartial = unzipSync(await readFile(await (await dl).path()))
  expect(strFromU8(afterPartial['index.html'])).toBe(html)
  expect(strFromU8(afterPartial['style.css'])).toBe('.cta { color: teal; }\n')
  expect(strFromU8(afterPartial['extra.css'])).toBe('.note { opacity: 0.8; }\n')
  expect(strFromU8(afterPartial['logo.svg'])).toBe(svg)

  // Now sync a real full archive that deletes extra.css: SyncDialog must list extra.css before confirmation.
  const fullV2Zip = Buffer.from(
    zipSync({
      'index.html': strToU8(html),
      'style.css': strToU8('.cta { color: teal; }\n'),
      'logo.svg': strToU8(svg)
    })
  )
  await page
    .locator('.bottomControl input[type=file]')
    .setInputFiles({ name: 'site-v2.zip', mimeType: 'application/zip', buffer: fullV2Zip })
  await expect(syncDialog).toBeVisible()
  await expect(syncDialog).toContainText('删除 1 个')
  await expect(syncDialog).toContainText('extra.css')
  await syncDialog.getByText('取消').click()
})

test('P0-sync-2: keeping local draft on deleted-file conflict produces a git-applyable new-file patch', async () => {
  const index = source('index.html', '<!doctype html><html><body><p>v1</p></body></html>\n')
  const oldCss = source('old.css', '.old { color: red; }\n')
  oldCss.text = '.old { color: blue; }\n'
  const current: Project = {
    sources: [index, oldCss],
    assets: [],
    entry: 'index.html',
    active: 'index.html',
    width: 800,
    height: 600
  }
  const incoming: Project = {
    sources: [source('index.html', '<!doctype html><html><body><p>v2</p></body></html>\n')],
    assets: [],
    entry: 'index.html',
    active: 'index.html',
    width: 800,
    height: 600
  }

  const plan = planProjectSync(current, incoming)
  expect(plan.conflicts.map((c) => c.id)).toEqual(['old.css:deleted'])

  applyProjectSync(current, incoming, { 'old.css:deleted': 'draft' })
  const kept = current.sources.find((f) => f.path === 'old.css')
  expect(kept).toBeTruthy()
  expect(kept!.created).toBe(true)
  expect(kept!.original).toBe('')

  const sel = buildSelectiveTexts(current, [], new Set())
  const patch = createUnifiedPatch(current, sel.texts)
  expect(patch).toContain('new file mode 100644')
  expect(patch).toContain('--- /dev/null')
  expect(patch).toContain('+++ b/old.css')

  // Apply the generated patch onto a clean v2 copy where old.css does NOT exist.
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-deleted-draft-patch-'))
  try {
    await writeFile(join(work, 'index.html'), incoming.sources[0].text, 'utf8')
    const patchPath = join(work, 'changes.patch')
    await writeFile(patchPath, patch, 'utf8')
    execFileSync('git', ['apply', '--check', patchPath], { cwd: work })
    execFileSync('git', ['apply', patchPath], { cwd: work })
    expect(await readFile(join(work, 'old.css'), 'utf8')).toBe('.old { color: blue; }\n')
  } finally {
    await rm(work, { recursive: true, force: true })
  }
})

test('P1-batch-1: cross-file batch undo is atomic on mismatch and capacity eviction never splits a batch', () => {
  const a = source('a.css', 'button { width: 90px; }\n')
  const b = source('b.css', 'button { height: 40px; }\n')
  const project: Project = {
    sources: [a, b],
    assets: [],
    entry: 'a.css',
    active: 'a.css',
    width: 800,
    height: 600
  }
  const { past, future, write, step } = projectHistory(project)

  // Write a 2-file batch: a.css first, b.css second (so b.css is popped first on undo).
  write(a, 'button { width: 120px; }\n', undefined, 1)
  write(b, 'button { height: 60px; }\n', undefined, 1)

  // Corrupt a.css externally so the second file in the undo batch fails validation.
  a.text = '/* external edit */'
  expect(() => step(false)).toThrow('文件内容已变化')
  // Atomicity: b.css must remain untouched and both entries must stay in past (nothing pushed to future).
  expect(b.text).toBe('button { height: 60px; }\n')
  expect(past).toHaveLength(2)
  expect(future).toHaveLength(0)

  // Restore a.css and verify normal undo + redo still work as a single batch.
  a.text = 'button { width: 120px; }\n'
  step(false)
  expect(a.text).toBe('button { width: 90px; }\n')
  expect(b.text).toBe('button { height: 40px; }\n')
  step(true)
  expect(a.text).toBe('button { width: 120px; }\n')
  expect(b.text).toBe('button { height: 60px; }\n')

  // Capacity eviction (> 200 entries) must evict the entire oldest batch instead of leaving half behind.
  for (let i = 0; i < 199; i++) {
    write(a, `button { width: ${121 + i}px; }\n`)
  }
  expect(past.length).toBeLessThanOrEqual(200)
  expect(past.some((e) => e.batch === 1)).toBe(false)
})

test('P1-batch-2: toggling one file of a cross-file corner drag in ChangesDialog toggles the whole batch', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const html =
    '<!doctype html><html><head><link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css"></head><body><button>Go</button></body></html>'
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      { name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) },
      { name: 'a.css', mimeType: 'text/css', buffer: Buffer.from('button { width: 90px; }\n') },
      { name: 'b.css', mimeType: 'text/css', buffer: Buffer.from('button { height: 40px; }\n') }
    ])
  await page.locator('.modebar').getByText('分屏').click()

  const btn = paper(page).locator('button')
  await btn.click()
  const handle = page.locator('[data-handle="se"]')
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 20, { steps: 4 })
  await page.mouse.up()

  await page.locator('.statusbar').getByText('2 项变更').click()
  const dialog = page.locator('.changeDialog')
  await dialog.getByText('按项筛选').click()

  const boxes = dialog.locator('.stepCheck input[type="checkbox"]')
  await expect(boxes).toHaveCount(2)
  await expect(boxes.nth(0)).toBeChecked()
  await expect(boxes.nth(1)).toBeChecked()

  // Unchecking the first entry must also uncheck its cross-file batch sibling.
  await boxes.nth(0).uncheck()
  await expect(boxes.nth(0)).not.toBeChecked()
  await expect(boxes.nth(1)).not.toBeChecked()

  // Re-checking restores both.
  await boxes.nth(1).check()
  await expect(boxes.nth(0)).toBeChecked()
  await expect(boxes.nth(1)).toBeChecked()
})

test('React preview gracefully stubs unbundled UI libraries, compound components, and lucide-react', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })

  const appSrc = `import { Button, Card } from '@intrix/ui'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Heart } from 'lucide-react'
import { motion } from 'framer-motion'
const Overlay = DialogPrimitive.Overlay
const _dn = Overlay.displayName
const items = [{ name: 'Org', icon: '/icons/org.svg' }]
export default function App() {
  return (
    <motion.div className="p-6" data-dn={_dn}>
      <Card>
        <Card.Header>
          <h1 className="title">Welcome</h1>
        </Card.Header>
        {items.map((it) => (
          <img key={it.name} className="dyn-icon" src={it.icon} alt={it.name} />
        ))}
        <Button className="cta">
          <Heart size={16} /> Sign in
        </Button>
      </Card>
    </motion.div>
  )
}
`
  const iconSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#12634e"/></svg>'
  const archive = Buffer.from(
    zipSync({
      'package.json': strToU8(
        JSON.stringify({
          name: 'intrix-demo',
          dependencies: { react: '^19.0.0', '@intrix/ui': 'workspace:*', 'lucide-react': '^1.0.0' }
        })
      ),
      'index.html': strToU8(
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      ),
      'public/icons/org.svg': strToU8(iconSvg),
      'src/global.css': strToU8(
        '@import "tailwindcss";\n@import "tw-animate-css";\n.title { font-size: 20px; }\n'
      ),
      'src/main.tsx': strToU8(
        "import { createRoot } from 'react-dom/client'\nimport './global.css'\nimport App from './App'\ncreateRoot(document.getElementById('root')!).render(<App />)\n"
      ),
      'src/App.tsx': strToU8(appSrc)
    })
  )

  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'intrix-demo.zip', mimeType: 'application/zip', buffer: archive })
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  await expect(paper(page).locator('h1.title')).toHaveText('Welcome')
  await expect(paper(page).locator('button.cta')).toContainText('Sign in')
  await expect(paper(page).locator('button.cta svg')).toBeVisible()
  await expect
    .poll(() =>
      paper(page)
        .locator('img.dyn-icon')
        .evaluate((e) => (e as HTMLImageElement).naturalWidth)
    )
    .toBe(48)
})

test('M1: applyChangesToLocalDir writes minimal diffs safely and blocks stale external conflicts', async () => {
  const disk = new Map<string, string>([
    ['src/styles.css', '.btn { border-radius: 12px; }\n'],
    [
      'src/App.tsx',
      'export default function App() { return <button className="btn">Go</button> }\n'
    ]
  ])
  function mkDir(prefix = ''): FsDirectoryHandle {
    return {
      kind: 'directory',
      name: prefix || 'root',
      async *entries() {
        /* unused in writeback */
      },
      async getDirectoryHandle(name: string) {
        return mkDir(prefix ? `${prefix}/${name}` : name)
      },
      async getFileHandle(name: string, opts?: { create?: boolean }): Promise<FsFileHandle> {
        const full = prefix ? `${prefix}/${name}` : name
        if (!opts?.create && !disk.has(full)) throw Error('NotFound: ' + full)
        return {
          kind: 'file',
          name,
          async getFile() {
            return new File([disk.get(full) ?? ''], name)
          },
          async createWritable() {
            let buf = ''
            return {
              async write(data: string) {
                buf += data
              },
              async close() {
                disk.set(full, buf)
              }
            }
          }
        }
      }
    }
  }

  const css = source('src/styles.css', '.btn { border-radius: 12px; }\n')
  css.text = '.btn { border-radius: 24px; }\n'
  const app = source('src/App.tsx', disk.get('src/App.tsx')!)
  const project: Project = {
    sources: [css, app],
    assets: [],
    entry: 'src/App.tsx',
    active: 'src/styles.css',
    width: 1080,
    height: 640
  }
  const dir = mkDir()

  // 1) Simulate external disk edit (colleague/Codex changed disk file) -> must block writeback!
  disk.set('src/styles.css', '.btn { border-radius: 8px; }\n')
  const blocked = await applyChangesToLocalDir(
    dir,
    project,
    new Map([['src/styles.css', css.text]])
  )
  expect(blocked.ok).toBe(false)
  expect(blocked.conflicts).toEqual(['src/styles.css'])
  expect(disk.get('src/styles.css')).toBe('.btn { border-radius: 8px; }\n')

  // 2) Restore matching baseline on disk -> writeback succeeds and advances project baseline!
  disk.set('src/styles.css', '.btn { border-radius: 12px; }\n')
  const ok = await applyChangesToLocalDir(dir, project, new Map([['src/styles.css', css.text]]))
  expect(ok.ok).toBe(true)
  expect(ok.written).toEqual(['src/styles.css'])
  expect(disk.get('src/styles.css')).toBe('.btn { border-radius: 24px; }\n')
  expect(css.original).toBe('.btn { border-radius: 24px; }\n')
})

test('M3.1: StyleInspector surfaces project CSS design tokens and applies var(--token) cleanly', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const html =
    '<!doctype html><html><head><link rel="stylesheet" href="tokens.css"></head><body><button class="cta">Save</button></body></html>'
  const css = `:root {
  --brand-primary: #087e72;
  --radius-lg: 24px;
}
.cta {
  border-radius: 8px;
  background-color: #333333;
}
`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([
      { name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) },
      { name: 'tokens.css', mimeType: 'text/css', buffer: Buffer.from(css) }
    ])
  await page.locator('.modebar').getByText('分屏').click()

  const btn = paper(page).locator('button.cta')
  await btn.click()

  // Focus border-radius -> --radius-lg token pill appears and writes var(--radius-lg).
  await field(page, 'border-radius').focus()
  const radiusPill = page.getByLabel('设计系统 Token').getByRole('button', { name: '--radius-lg' })
  await expect(radiusPill).toBeVisible()
  await radiusPill.click()
  await expect(btn).toHaveCSS('border-radius', '24px')

  // Focus background-color -> --brand-primary token pill appears and writes var(--brand-primary).
  await field(page, 'background-color').focus()
  const colorPill = page
    .getByLabel('设计系统 Token')
    .getByRole('button', { name: '--brand-primary' })
  await expect(colorPill).toBeVisible()
  await colorPill.click()
  await expect(btn).toHaveCSS('background-color', 'rgb(8, 126, 114)')

  const dl = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const outCss = strFromU8(unzipSync(await readFile(await (await dl).path()))['tokens.css'])
  expect(outCss).toContain('border-radius: var(--radius-lg);')
  expect(outCss).toContain('background-color: var(--brand-primary);')
})

test('M3.2: structural editing duplicates, reorders, deletes, and undoes elements cleanly in source', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const html = `<!doctype html>
<html>
<body>
  <main>
    <button class="a">First</button>
    <button class="b">Second</button>
  </main>
</body>
</html>
`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) }])
  await page.locator('.modebar').getByText('分屏').click()

  const bar = page.getByLabel('元素结构操作')

  // 1) Reorder: move First down -> Second comes before First.
  await paper(page).locator('button.a').click()
  await bar.getByRole('button', { name: '下移' }).click()
  await expect(paper(page).locator('button').nth(0)).toHaveText('Second')
  await expect(paper(page).locator('button').nth(1)).toHaveText('First')

  // 2) Duplicate: duplicate Second -> 3 buttons total.
  await paper(page).locator('button.b').click()
  await bar.getByRole('button', { name: '复制' }).click()
  await expect(paper(page).locator('button')).toHaveCount(3)

  // 3) Delete: delete First -> 2 buttons remain.
  await paper(page).locator('button.a').click()
  await bar.getByRole('button', { name: '删除' }).click()
  await expect(paper(page).locator('button')).toHaveCount(2)
  await expect(paper(page).locator('button.a')).toHaveCount(0)

  // 4) Undo restores First.
  await page.getByTitle('撤销代码修改').click()
  await expect(paper(page).locator('button')).toHaveCount(3)
  await expect(paper(page).locator('button.a')).toHaveText('First')

  // 5) Figma-style Cmd/Ctrl+D duplicates selected element directly from canvas.
  await paper(page).locator('button.a').click()
  await expect(page.getByLabel('画布快捷操作')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+d')
  await expect(paper(page).locator('button')).toHaveCount(4)
})

test('BUG-01 & BUG-10: applyChangesToLocalDir blocks overwriting existing paths on create and rolls back partial multi-file failures', async () => {
  const { applyChangesToLocalDir } = await import('../src/web/localDir')
  const makeSrc = (path: string, original: string, text = original, created?: true) => ({
    path,
    original,
    text,
    ...(created ? { created } : {})
  })

  const disk = new Map<string, string>([
    ['a.css', 'a'],
    ['b.css', 'b'],
    ['new.css', 'existing on disk']
  ])
  const dirs = new Set<string>(['existing-dir'])
  let failPath = ''

  const makeNotFound = () => Object.assign(Error('not found'), { name: 'NotFoundError' })
  const makeTypeMismatch = () =>
    Object.assign(Error('type mismatch'), { name: 'TypeMismatchError' })

  const mockDir: Parameters<typeof applyChangesToLocalDir>[0] = {
    kind: 'directory',
    name: 'mock',
    async *entries() {},
    async getDirectoryHandle(name, opts) {
      if (dirs.has(name)) return mockDir
      if (disk.has(name)) throw makeTypeMismatch()
      if (!opts?.create) throw makeNotFound()
      dirs.add(name)
      return mockDir
    },
    async getFileHandle(name, opts) {
      if (dirs.has(name)) throw makeTypeMismatch()
      if (!disk.has(name)) {
        if (!opts?.create) throw makeNotFound()
        disk.set(name, '')
      }
      return {
        kind: 'file',
        name,
        async getFile() {
          return new File([disk.get(name) ?? ''], name)
        },
        async createWritable() {
          let buf = disk.get(name) ?? ''
          return {
            async write(data: string) {
              if (name === failPath) throw Error('disk full')
              buf = data
            },
            async close() {
              disk.set(name, buf)
            },
            async abort() {}
          }
        }
      }
    },
    async removeEntry(name) {
      disk.delete(name)
    }
  }

  // BUG-01: creating `new.css` when disk already has `new.css` must be rejected cleanly.
  const createdFile = makeSrc('new.css', '', 'draft', true)
  const proj1 = {
    sources: [createdFile],
    assets: [],
    entry: 'new.css',
    active: 'new.css',
    width: 800,
    height: 600
  }
  const r1 = await applyChangesToLocalDir(mockDir, proj1, new Map([['new.css', 'draft']]))
  expect(r1.ok).toBe(false)
  expect(r1.conflicts).toContain('new.css')
  expect(disk.get('new.css')).toBe('existing on disk')

  // BUG-10: second file fails mid-batch -> first file rolled back on disk & baseline untouched!
  const fileA = makeSrc('a.css', 'a', 'A')
  const fileB = makeSrc('b.css', 'b', 'B')
  const proj2 = {
    sources: [fileA, fileB],
    assets: [],
    entry: 'a.css',
    active: 'a.css',
    width: 800,
    height: 600
  }
  failPath = 'b.css'
  const r2 = await applyChangesToLocalDir(
    mockDir,
    proj2,
    new Map([
      ['a.css', 'A'],
      ['b.css', 'B']
    ])
  )
  expect(r2.ok).toBe(false)
  expect(r2.rolledBack).toEqual(['a.css'])
  expect(r2.unrecovered).toEqual([])
  expect(disk.get('a.css')).toBe('a')
  expect(disk.get('b.css')).toBe('b')
  expect(fileA.original).toBe('a')
  expect(fileB.original).toBe('b')
})

test('BUG-04: elementOps ignores closing tags inside JSX string and template expressions', async () => {
  const { deleteElement, duplicateElement } = await import('../src/web/elementOps')

  const text = 'const App = () => <main><div>{"</div>"}</div><p>OK</p></main>'
  const from = text.indexOf('<div>')
  expect(deleteElement(text, { tag: 'div', from, to: from + 5 })).toBe(
    'const App = () => <main><p>OK</p></main>'
  )

  const tpl = 'const App = () => <main><div>{`</div>${"</div>"}`}</div><p>OK</p></main>'
  const tFrom = tpl.indexOf('<div>')
  expect(deleteElement(tpl, { tag: 'div', from: tFrom, to: tFrom + 5 })).toBe(
    'const App = () => <main><p>OK</p></main>'
  )
  expect(duplicateElement(text, { tag: 'div', from, to: from + 5 }, 'src/App.tsx')).toBe(
    'const App = () => <main><div>{"</div>"}</div><div>{"</div>"}</div><p>OK</p></main>'
  )
})
