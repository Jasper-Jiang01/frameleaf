import { test, expect, type Page } from '@playwright/test'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const paper = (p: Page) => p.frameLocator('.livePaper iframe')
const field = (p: Page, name: string) => p.locator('.property [data-property="' + name + '"]')
const trust = (p: Page) => p.getByText('信任并预览').click()
const enter = async (p: Page, name: string, value: string) => {
  await field(p, name).fill(value)
  await field(p, name).press('Enter')
}
async function download(p: Page) {
  const wait = p.waitForEvent('download')
  await p.getByTitle('下载 React 工程 ZIP').click()
  return await readFile(await (await wait).path())
}
async function upload(p: Page, buffer: Buffer) {
  await p
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'react-notes.zip', mimeType: 'application/zip', buffer })
  await expect(p.locator('.studio.visual')).toBeVisible()
  await p.locator('.modebar').getByText('分屏').click()
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})

test('React folder import, component path, CSS rule & JSX inline writes, interactive state, export and reopen', async ({
  page
}) => {
  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/react-notes'))
  await expect(page.locator('.vueTrust')).toBeVisible()
  await page.locator('.modebar').getByText('分屏').click()
  await expect(page.locator('.vueRuntime')).toHaveCount(0)
  await trust(page)

  const firstButton = paper(page).locator('button.save').first()
  await expect(firstButton).toHaveCSS('border-radius', '12px')

  // Select the first .save button via the canvas and verify React component owners & repeated instances.
  await firstButton.click()
  await expect(page.locator('.fileTabs .current')).toHaveText('NoteCard.tsx')
  await expect(page.getByLabel('组件路径').locator('button[aria-current]')).toHaveText([
    'App',
    'NoteCard #1'
  ])
  await expect(page.locator('.instanceNav')).toContainText('1 / 2')

  // 1) Shared rule edit: switch scope to 原规则 and update border-radius in src/styles.css.
  await page.locator('.property').getByText('原规则', { exact: true }).click()
  await enter(page, 'border-radius', '24')
  await expect(firstButton).toHaveCSS('border-radius', '24px')
  await expect(paper(page).locator('button.save').nth(1)).toHaveCSS('border-radius', '24px')
  await page.getByRole('button', { name: /^(同步到代码|定位修改)$/ }).click()
  await expect(page.locator('.fileTabs .current')).toHaveText('styles.css')
  await expect(page.locator('.cm-activeLine').first()).toContainText('border-radius: 24px')

  // Undo & redo across files.
  await page.getByTitle('撤销代码修改').click()
  await expect(field(page, 'border-radius')).toHaveValue('12px')
  await page.getByTitle('重做代码修改').click()
  await expect(field(page, 'border-radius')).toHaveValue('24px')

  // 2) JSX inline style writeback: switch scope to 模板行内 and verify valid style={{ ... }} in NoteCard.tsx.
  await firstButton.click()
  await page.locator('.property').getByText('模板行内', { exact: true }).click()
  await enter(page, 'background-color', '#087e72')
  await expect(firstButton).toHaveCSS('background-color', 'rgb(8, 126, 114)')
  await expect(page.locator('.fileTabs .current')).toHaveText('NoteCard.tsx')

  // 3) Export ZIP and verify minimal diff, valid JSX style, and zero instrumentation leakage.
  const zip = await download(page)
  const files = unzipSync(zip)
  const stylesOut = strFromU8(files['src/styles.css'])
  const originalStyles = await readFile('examples/react-notes/src/styles.css', 'utf8')
  expect(stylesOut).toBe(originalStyles.replace('border-radius: 12px;', 'border-radius: 24px;'))

  const cardOut = strFromU8(files['src/components/NoteCard.tsx'])
  expect(cardOut).toContain('style={{ backgroundColor: "#087e72" }}')
  expect(cardOut).not.toContain('data-fl-template')
  expect(cardOut).not.toContain('__flSource')
  expect(cardOut).toContain('onClick={() => setLikes((count) => count + 1)}')

  for (const name of ['index.html', 'package.json', 'src/main.tsx', 'src/App.tsx']) {
    expect(Buffer.from(files[name])).toEqual(await readFile('examples/react-notes/' + name))
  }

  // 4) Reopen exported ZIP and verify interactive React state still works.
  await upload(page, zip)
  await trust(page)
  await expect(paper(page).locator('button.save').first()).toHaveCSS('border-radius', '24px')
  await expect(paper(page).locator('button.save').first()).toHaveCSS(
    'background-color',
    'rgb(8, 126, 114)'
  )

  await page.getByText('交互预览', { exact: true }).click()
  const app = page.frameLocator('.vueRuntime')
  await expect(page.locator('.vueRuntime')).toHaveAttribute('sandbox', 'allow-scripts')
  await app.locator('button.save').first().press('Enter')
  await expect(app.locator('button.save').first()).toHaveText('Liked (1)')
  await expect(app.locator('.status').first()).toHaveText('Saved locally')
})

test('React + Tailwind project edits static utility classes in-place and blocks dynamic className miswrites', async ({
  page
}) => {
  const cardSource = `import { useState } from 'react'

export default function Card() {
  const [saved, setSaved] = useState(false)
  return (
    <section className="p-6 rounded-2xl bg-white shadow-md flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-slate-900">Tailwind card</h1>
      <button
        className="px-4 py-3 rounded-xl bg-emerald-700 text-white font-semibold cursor-pointer"
        onClick={() => setSaved(!saved)}
      >
        {saved ? 'Saved' : 'Save'}
      </button>
      <span className={saved ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
        {saved ? 'Done' : 'Pending'}
      </span>
    </section>
  )
}
`
  const archive = Buffer.from(
    zipSync({
      'package.json': strToU8(
        JSON.stringify({
          name: 'tw-react',
          dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' }
        })
      ),
      'index.html': strToU8(
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      ),
      'src/index.css': strToU8('@import "tailwindcss";\n'),
      'src/main.tsx': strToU8(
        "import { createRoot } from 'react-dom/client'\nimport Card from './Card'\nimport './index.css'\ncreateRoot(document.getElementById('root')!).render(<Card />)\n"
      ),
      'src/Card.tsx': strToU8(cardSource)
    })
  )

  await upload(page, archive)
  await trust(page)

  const button = paper(page).locator('button')
  await expect(button).toHaveCSS('border-radius', '12px')
  await expect(button).toHaveCSS('background-color', 'rgb(4, 120, 87)')

  await button.click()
  await enter(page, 'border-radius', '24')
  await expect(button).toHaveCSS('border-radius', '24px')
  await enter(page, 'background-color', '#087e72')
  await expect(button).toHaveCSS('background-color', 'rgb(8, 126, 114)')

  // Dynamic className element falls back cleanly to JSX inline style in Auto scope
  // while preserving dynamic className verbatim, and blocks overwriting shared rule in Rule scope.
  await paper(page).locator('span').click()
  await page.getByRole('button', { name: /共享样式|原规则/ }).click()
  await enter(page, 'color', '#e11d48')
  await expect(page.locator('.toast')).toContainText('动态类名')

  await page.getByRole('button', { name: '自动', exact: true }).click()
  await enter(page, 'color', '#e11d48')
  await expect(paper(page).locator('span')).toHaveCSS('color', 'rgb(225, 29, 72)')

  const exported = unzipSync(await download(page))
  const outCard = strFromU8(exported['src/Card.tsx'])
  expect(outCard).toBe(
    cardSource
      .replace('rounded-xl', 'rounded-3xl')
      .replace('bg-emerald-700', 'bg-[#087e72]')
      .replace(
        "<span className={saved ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>",
        "<span className={saved ? 'text-emerald-700 font-semibold' : 'text-slate-500'} style={{ color: \"#e11d48\" }}>"
      )
  )
})

test('duplicating or deleting a React component single root JSX element auto-wraps Fragment / empty Fragment without breaking compilation', async ({
  page
}) => {
  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/react-notes'))
  await trust(page)

  // 1) Select root `.page` element of App.tsx and duplicate it -> auto-wraps in <>...</>.
  await page.locator('.outlineList .treeRow').filter({ hasText: '.page' }).first().click()
  await page.getByLabel('元素结构操作').getByRole('button', { name: '复制' }).click()

  await expect(paper(page).locator('.page')).toHaveCount(2)
  await expect(page.locator('.statusbar')).toContainText('1 项变更')
  await expect(page.locator('.vueProblem')).toHaveCount(0)

  // Undo back to 1 root `.page`, then delete the sole root `.page` -> replaces with <></> cleanly!
  await page.keyboard.press('ControlOrMeta+z')
  await expect(paper(page).locator('.page')).toHaveCount(1)
  await page.locator('.outlineList .treeRow').filter({ hasText: '.page' }).first().click()
  await page.getByLabel('元素结构操作').getByRole('button', { name: '删除' }).click()

  await expect(paper(page).locator('.page')).toHaveCount(0)
  await expect(page.locator('.vueProblem')).toHaveCount(0)
})

test('React Tailwind edits static base string inside cn(...) while preserving conditional branch verbatim', async ({
  page
}) => {
  const cardSource = `function cn(...xs: (string | false | undefined)[]) {
  return xs.filter(Boolean).join(' ')
}
export default function Card({ active = true, dynClass = 'text-slate-500' }: { active?: boolean; dynClass?: string }) {
  return (
    <main className="p-6">
      <button className={cn('px-4 py-2 rounded-lg', active && 'bg-sky-500')}>Save</button>
      <span className={dynClass}>Note</span>
    </main>
  )
}
`
  const archive = Buffer.from(
    zipSync({
      'package.json': strToU8(
        JSON.stringify({
          name: 'react-cn-demo',
          dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', tailwindcss: '^4.0.0' }
        })
      ),
      'index.html': strToU8(
        '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
      ),
      'src/index.css': strToU8('@import "tailwindcss";\n'),
      'src/main.tsx': strToU8(
        "import { createRoot } from 'react-dom/client'\nimport Card from './Card'\nimport './index.css'\ncreateRoot(document.getElementById('root')!).render(<Card />)\n"
      ),
      'src/Card.tsx': strToU8(cardSource)
    })
  )

  await upload(page, archive)
  await trust(page)

  const button = paper(page).locator('button')
  await button.click()
  await expect(page.locator('.styleInspector')).toContainText('Tailwind cn()')
  await expect(page.locator('.styleInspector')).toContainText('仅修改基础静态类，条件分支保持不变')

  await enter(page, 'border-radius', '24')
  await expect(button).toHaveCSS('border-radius', '24px')

  // Pure dynamic className={dynClass} remains protected when editing shared rule.
  await paper(page).locator('span').click()
  await page.getByRole('button', { name: /共享样式|原规则/ }).click()
  await enter(page, 'color', '#e11d48')
  await expect(page.locator('.toast')).toContainText('动态类名')

  const exported = unzipSync(await download(page))
  const outCard = strFromU8(exported['src/Card.tsx'])
  expect(outCard).toContain("className={cn('px-4 py-2 rounded-3xl', active && 'bg-sky-500')}")
  expect(outCard).toContain('<span className={dynClass}>Note</span>')
})

test('React snapshots keep local image references compact and retain edits during runtime mutations', async ({
  page
}) => {
  await page.evaluate(() => {
    window.addEventListener('message', (e) => {
      if (typeof e.data?.body === 'string')
        document.body.dataset.snapshotSize = String(e.data.body.length)
    })
  })
  const archive = zipSync({
    'src/App.tsx': strToU8(`export default function App(){
      const icon = '/icons/logo.svg'
      return <main><h1>Title</h1><img src={icon}/><img src={icon}/><div style={{backgroundImage:'url('+icon+')'}}/></main>
    }`),
    'public/icons/logo.svg': strToU8(
      '<svg xmlns="http://www.w3.org/2000/svg" width="42" height="42">' +
        ' '.repeat(120000) +
        '</svg>'
    )
  })
  await upload(page, Buffer.from(archive))
  await trust(page)
  const img = paper(page).locator('img').first()
  await expect(img).toHaveJSProperty('naturalWidth', 42)
  await expect(paper(page).locator('main div')).toHaveCSS(
    'background-image',
    /^url\("data:image\/svg/
  )
  expect(Number(await page.locator('body').getAttribute('data-snapshot-size'))).toBeLessThan(10000)
  const title = paper(page).locator('h1')
  await title.click()
  await enter(page, 'font-size', '36')
  await expect(title).toHaveCSS('font-size', '36px')
  const size = await page.locator('body').getAttribute('data-snapshot-size')
  await page
    .frameLocator('.vueRuntime')
    .locator('main')
    .evaluate((el) => el.setAttribute('data-clock', 'updated'))
  await expect(page.locator('body')).not.toHaveAttribute('data-snapshot-size', size!)
  await expect(title).toHaveCSS('font-size', '36px')
  const files = unzipSync(await download(page))
  expect(strFromU8(files['src/App.tsx'])).toContain('36px')
})
