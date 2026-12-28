import { test, expect, type Page } from '@playwright/test'
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate'
import { readFile } from 'node:fs/promises'
const mode = (page: Page, name: string) =>
  page.locator('.modebar').getByRole('button', { name, exact: true })
const live = (page: Page) => page.frameLocator('.livePaper iframe')
const upload = (page: Page) => page.locator('input[type=file]').first()
const file = (name: string, text: string) => ({
  name,
  mimeType: name.endsWith('css') ? 'text/css' : 'text/html',
  buffer: Buffer.from(text)
})
async function type(page: Page, text: string) {
  const cm = page.locator('.cm-content')
  await cm.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(text)
}
test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})
test('design conversion, selection, live editing, compare and independent draft', async ({
  page
}) => {
  await page.getByRole('button', { name: '项目中心' }).click()
  await page.getByRole('button', { name: '音乐播放器 · 设计示例' }).click()
  await expect(page.getByText('示例文件')).toBeVisible()
  await mode(page, '分屏').click()
  await expect(live(page).getByText('Distant Peaks')).toBeVisible()
  expect(
    await live(page)
      .locator('img')
      .nth(2)
      .evaluate((img) => (img as HTMLImageElement).naturalWidth)
  ).toBeGreaterThan(0)
  await live(page).getByText('Distant Peaks').click()
  await expect(page.locator('.elementName')).toContainText('distant-peaks')
  await expect(page.locator('.cm-activeLine').first()).toContainText('Distant Peaks')
  await type(page, '<main><h1>Frameleaf test</h1></main>')
  await expect(live(page).getByText('Frameleaf test')).toBeVisible()
  await page.getByRole('button', { name: '对比', exact: true }).click()
  await expect(page.frameLocator('.reviewStage iframe').getByText('Frameleaf test')).toBeVisible()
  await page.getByRole('button', { name: '差异', exact: true }).click()
  await expect(page.locator('.heat canvas')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '项目中心' }).click()
  await page.getByRole('button', { name: /矢量设计稿画布/ }).click()
  await expect(page.getByText('Music Player', { exact: true })).toBeVisible()
  await mode(page, '代码').click()
  await expect(page.locator('.cm-content')).toContainText('Frameleaf test')
  await expect(page.getByText('网页已保存到本地')).toBeVisible()
  await page.reload()
  await expect(page.getByText(/空白项目|已保存到本地/)).toBeVisible({ timeout: 18000 })
  await mode(page, '分屏').click()
  await expect(live(page).getByText('Frameleaf test')).toBeVisible()
})
test('import HTML and CSS, edit, undo, review change, export ZIP, restore', async ({ page }) => {
  await upload(page).setInputFiles([
    file('index.html', '<link rel="stylesheet" href="./main.css"><button>送出</button>'),
    file('main.css', 'button { color: blue }')
  ])
  await expect(page.locator('.studio.visual')).toBeVisible()
  await mode(page, '分屏').click()
  const button = live(page).getByText('送出')
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 255)')
  await page.locator('.fileTabs').getByText('main.css').click()
  await type(page, 'button { color: red; border-radius: 12px; }')
  await expect(button).toHaveCSS('color', 'rgb(255, 0, 0)')
  await page.getByTitle('撤销代码修改').click()
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 255)')
  await page.getByTitle('重做代码修改').click()
  await expect(button).toHaveCSS('border-radius', '12px')
  const dl = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const zip = unzipSync(await readFile(await (await dl).path()))
  expect(strFromU8(zip['main.css'])).toContain('color: red')
  expect(strFromU8(zip['index.html'])).not.toContain('data-fl-node')
  await page.getByText('1 项变更').click()
  await expect(page.locator('.added')).toContainText('color: red')
  await page.getByText('恢复当前文件').click()
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(button).toHaveCSS('color', 'rgb(0, 0, 255)')
})
test('responsive sample, drag and keyboard resize, independent run', async ({ page }) => {
  await mode(page, '分屏').click()
  await page.getByText('响应式示例').click()
  await expect(live(page).locator('.player')).toHaveCSS('flex-direction', 'row')
  const separator = page.getByRole('separator', { name: '调整分屏' })
  const box = (await separator.boundingBox())!
  await page.mouse.move(box.x + 16, box.y + 4)
  await page.mouse.down()
  await page.mouse.move(box.x + 16, box.y - 90, { steps: 4 })
  await page.mouse.up()
  expect(Number(await separator.getAttribute('aria-valuenow'))).toBeLessThan(54)
  await page.getByTitle('左右分屏').click()
  await separator.press('ArrowRight')
  await page.getByTitle('Mobile', { exact: true }).click()
  await expect(live(page).locator('.player')).toHaveCSS('flex-direction', 'column')
  await page.getByTitle('运行网页').click()
  await expect(page.frameLocator('.runner iframe').locator('.player')).toHaveCSS(
    'flex-direction',
    'row'
  )
  await page.keyboard.press('Escape')
  await expect(page.locator('.runner')).toHaveCount(0)
})
test('local folder preserves relative CSS, artwork, nested pages and blocks active preview content', async ({
  page
}, info) => {
  const { mkdir, writeFile } = await import('node:fs/promises')
  const dir = info.outputPath('site')
  await mkdir(dir + '/styles', { recursive: true })
  await writeFile(
    dir + '/index.html',
    '<link rel="stylesheet" href="./styles/s.css"><main>Local</main><script>document.body.remove()</script><img src="https://outside.invalid/test.png">'
  )
  await writeFile(dir + '/styles/s.css', 'main{background-image:url(../logo.svg)}')
  await writeFile(
    dir + '/logo.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"><rect width="5" height="5" fill="blue"/></svg>'
  )
  await writeFile(dir + '/other.html', '<h1>Other page</h1>')
  const external: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('outside.invalid')) external.push(req.url())
  })
  await mode(page, '分屏').click()
  await page.locator('input[webkitdirectory]').setInputFiles(dir)
  await expect(page.locator('.studio.visual')).toBeVisible()
  await mode(page, '分屏').click()
  await expect(live(page).getByText('Local')).toHaveCSS('background-image', /data:image\/svg/)
  await expect(live(page).locator('script')).toHaveCount(0)
  await expect(page.locator('.statusbar')).toContainText('资源未加载')
  expect(external).toEqual([])
  await page.locator('.fileTabs').getByText('other.html').click()
  await expect(live(page).getByText('Other page')).toBeVisible()
})
test('CSS-only import, stylesheet attachment and restored tab histories', async ({ page }) => {
  await upload(page).setInputFiles(file('theme.css', '.submit{color:purple}'))
  await expect(page.locator('.studio.visual')).toBeVisible()
  await mode(page, '分屏').click()
  await expect(live(page).getByText('提交')).toHaveCSS('color', 'rgb(128, 0, 128)')
  await type(page, 'button{color:darkgreen}')
  await page.locator('.fileTabs').getByText('index.html').click()
  await type(page, '<button>new</button>')
  await expect(live(page).getByText('new')).toBeVisible()
  await page.locator('.fileTabs').getByText('theme.css').click()
  await page.getByText('关联到 index.html').click()
  await expect(live(page).getByText('new')).toHaveCSS('color', 'rgb(0, 100, 0)')
  await page.locator('.fileTabs').getByText('index.html').click()
  await expect(page.locator('.cm-content')).toContainText('theme.css')
})

test('narrow screens keep mode controls and code workspace accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await mode(page, '分屏').click()
  await expect(page.locator('.cm-content')).toBeVisible()
  await expect(page.locator('.livePaper')).toBeVisible()
  await expect
    .poll(() => page.locator('.mainHead').evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true)
  await page.getByTitle('切换文件栏').click()
  await expect(page.locator('.navigator')).toBeVisible()
  await page.locator('.quick').getByTitle('新建网页').click()
  await expect(live(page).locator('body')).toBeEmpty()
  await mode(page, '代码').click()
  await expect(page.locator('.browserPane')).not.toBeVisible()
  await page.getByRole('button', { name: '项目中心' }).click()
  await page.getByRole('button', { name: /矢量设计稿画布/ }).click()
  await expect(page.locator('.surface')).toBeVisible()
})

test('resizing a desktop split to phone width closes overlapping panels', async ({ page }) => {
  await mode(page, '分屏').click()
  await page.getByTitle('左右分屏').click()
  await page.setViewportSize({ width: 390, height: 780 })
  await expect(page.locator('.navigator')).toHaveCount(0)
  await expect(page.locator('.property')).toHaveCount(0)
  await expect(page.getByRole('separator', { name: '调整分屏' })).toHaveAttribute(
    'aria-orientation',
    'horizontal'
  )
  await page.getByTitle('切换文件栏').click()
  await page.getByTitle('切换属性栏').click()
  await expect(page.locator('.navigator')).toHaveCount(0)
  await expect(page.locator('.property')).toHaveCount(1)
})

test('BUG-07 & BUG-09: inline text edit blocks Shift+Enter on normal paragraphs and keeps Cmd/Ctrl+Z inside text editing', async ({
  page
}) => {
  const html = `<!doctype html>
<style>
  body { padding: 90px }
  #target {
    display: block;
    width: 180px;
    height: 75px;
    background: orange;
    font-size: 18px;
    white-space: normal;
  }
</style>
<div id="target">Hello</div>`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) }])
  await mode(page, '设计').click()

  const target = page.frameLocator('.livePaper iframe').locator('#target')
  await expect(target).toBeVisible()
  const before = (await target.boundingBox())!

  // 1) Drag target right so there is a layout edit on the project undo stack.
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 35, before.y + before.height / 2, {
    steps: 5
  })
  await page.mouse.up()
  await expect(page.locator('[data-property="left"]')).toBeVisible()
  const movedBox = (await target.boundingBox())!
  expect(movedBox.x - before.x).toBeGreaterThan(20)

  // 2) BUG-09: double-click to edit text, type "Other", press Cmd/Ctrl+Z -> must NOT undo the drag move!
  await target.dblclick()
  await page.keyboard.type('Other')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('Escape')
  const afterInlineUndo = (await target.boundingBox())!
  expect(Math.abs(afterInlineUndo.x - movedBox.x)).toBeLessThanOrEqual(2)

  // 3) BUG-07: Shift+Enter in white-space: normal shows notice and prevents silent "AlphaBeta" gluing.
  await target.dblclick()
  await page.keyboard.type('Alpha')
  await page.keyboard.press('Shift+Enter')
  await expect(page.locator('.toast')).toContainText('单行文本')
  await page.keyboard.press('Escape')
})

test('editing in code mode syncs immediately on returning to design mode and allows visual edits', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  const html = `<!doctype html><style>#box{width:120px;height:60px;background:#3b82f6;color:#fff;}</style><div id="box">Before</div>`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) }])

  // Switch to Code mode and modify text + style.
  await mode(page, '代码').click()
  const editor = page.locator('.cm-content')
  await expect(editor).toBeVisible()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(
    `<!doctype html><style>#box{width:180px;height:60px;background:#10b981;color:#fff;}</style><div id="box">AfterCodeEdit</div>`
  )

  // Switch straight back to Design mode — canvas must immediately show updated text & CSS.
  await mode(page, '设计').click()
  const box = page.frameLocator('.livePaper iframe').locator('#box')
  await expect(box).toHaveText('AfterCodeEdit')
  await expect(box).toHaveCSS('width', '180px')

  // Immediately edit in Design mode — must work without "正在刷新预览" block.
  await box.click()
  const widthInput = page.locator('[data-property="width"]')
  await widthInput.fill('240')
  await widthInput.press('Enter')
  await expect(box).toHaveCSS('width', '240px')
})

test('static design mode keeps iframe untouched across edits and auto-writes net diff on switching to code mode', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  const html = `<!doctype html><style>#card{width:140px;height:80px;border-radius:8px;background:#2563eb;color:#fff;}</style><div id="card">Initial</div>`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) }])

  const card = page.frameLocator('.livePaper iframe').locator('#card')
  await expect(card).toBeVisible()

  // Stamp a marker on the static iframe window to prove ZERO iframe reloads occur during visual edits.
  await card.evaluate(() => {
    ;(window as unknown as { __staticStamp?: string }).__staticStamp = 'alive-1'
  })

  await card.click()
  const widthInput = page.locator('[data-property="width"]')
  await widthInput.fill('180')
  await widthInput.press('Enter')
  await widthInput.fill('220')
  await widthInput.press('Enter')
  await expect(card).toHaveCSS('width', '220px')

  const textInput = page.locator('.property').getByLabel('文本内容')
  await textInput.fill('Final Title')
  await textInput.press('Enter')
  await expect(card).toHaveText('Final Title')

  // Verify static iframe was NEVER reloaded across multiple style + text edits!
  const stamp = await card.evaluate(
    () => (window as unknown as { __staticStamp?: string }).__staticStamp
  )
  expect(stamp).toBe('alive-1')

  // Switch to Code mode -> automatically compiles net diff into source code.
  await mode(page, '代码').click()
  await expect(page.locator('.cm-content')).toContainText('width:220px')
  await expect(page.locator('.cm-content')).toContainText('>Final Title<')

  // In split mode the source follows idle edits without a manual sync.
  await mode(page, '分屏').click()
  await expect(card).toHaveCSS('width', '220px')
  await card.click()
  const radiusInput = page.locator('[data-property="border-radius"]')
  await radiusInput.fill('24')
  await radiusInput.press('Enter')
  await expect(card).toHaveCSS('border-radius', '24px')
  await expect(page.locator('.cm-content')).toContainText('border-radius:8px')
  await expect(page.locator('.cm-content')).toContainText('border-radius:24px')
  await widthInput.fill('321')
  await expect(page.locator('.cm-content')).toContainText('width:321px')
  await expect(widthInput).toBeFocused()
  await textInput.fill('更新标题')
  await expect(page.locator('.cm-content')).toContainText('>更新标题<')
  await expect(page.locator('.cm-content')).toContainText('border-radius:24px')
  await page.getByTitle('撤销代码修改').click()
  await expect(page.locator('.cm-content')).toContainText('>Final Title<')
  await page.getByTitle('重做代码修改').click()
  await expect(page.locator('.cm-content')).toContainText('>更新标题<')
})

test('visual autosave persists pending edits and undo/redo before any code sync', async ({
  page
}) => {
  await upload(page).setInputFiles([
    file('index.html', '<link rel="stylesheet" href="./main.css"><h1>Original</h1>'),
    file('main.css', 'h1 { font-size: 23px }')
  ])
  const title = live(page).locator('h1')
  const saved = page.getByText('网页已保存到本地')
  await expect(title).toHaveCSS('font-size', '23px')
  await expect(saved).toBeVisible()
  await title.click()
  const size = page.locator('[data-property="font-size"]')
  await size.fill('32')
  await size.press('Enter')
  await expect(title).toHaveCSS('font-size', '32px')
  await expect(saved).toBeVisible()
  const text = page.locator('.property').getByLabel('文本内容')
  await text.fill('Edited')
  await text.press('Enter')
  await expect(title).toHaveText('Edited')
  await page.getByTitle('撤销修改', { exact: true }).click()
  await expect(title).toHaveText('Original')
  await expect(saved).toBeVisible()
  await page.getByTitle('重做修改', { exact: true }).click()
  await expect(title).toHaveText('Edited')
  await expect(saved).toBeVisible()
  await page.reload()
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await mode(page, '设计').click()
  await expect(title).toHaveText('Edited')
  await expect(title).toHaveCSS('font-size', '32px')
  await expect(page.locator('.statusbar')).toContainText('2 项变更')
})

test('static ZIP keeps script bytes and dependencies without running scripts or including excluded files', async ({
  page
}) => {
  const script = strToU8('\ufeffdocument.querySelector("h1").textContent="ran"\r\n')
  const bundle = zipSync({
    'index.html': strToU8('<h1>Safe</h1><script src="js/app.js"></script>'),
    'js/app.js': script,
    'js/data.json': strToU8('{"ok":true}'),
    '.env': strToU8('excluded'),
    'private.key': strToU8('excluded')
  })
  await upload(page).setInputFiles({
    name: 'static.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(bundle)
  })
  await expect(live(page).locator('h1')).toHaveText('Safe')
  await expect(live(page).locator('script')).toHaveCount(0)
  const dl = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const zip = unzipSync(await readFile(await (await dl).path()))
  expect(Object.keys(zip).sort()).toEqual(['index.html', 'js/app.js', 'js/data.json'])
  expect(zip['js/app.js']).toEqual(script)
  expect(strFromU8(zip['index.html'])).toContain('js/app.js')
})

test('media query scope explains all-width inline overrides and the shared alternative', async ({
  page
}) => {
  await upload(page).setInputFiles([
    file(
      'index.html',
      '<style>@media (max-width: 620px) {.row {display:flex;gap:10px}}</style><div class="row">A</div><div class="row">B</div>'
    )
  ])
  await page.getByTitle('在桌面与手机断点间快速切换复核').click()
  const row = live(page).locator('.row').first()
  await expect(row).toHaveCSS('gap', '10px')
  await row.click()
  await page.locator('[data-property="gap"]').focus()
  await expect(page.locator('.property')).toContainText('所有屏宽')
  await page.locator('.property').getByText('共享样式', { exact: true }).click()
  await expect(page.locator('.property')).toContainText('仅在该媒体查询生效')
})

test('duplicating a layer after idle edits uses the updated opening tag positions', async ({
  page
}) => {
  await upload(page).setInputFiles([
    file(
      'index.html',
      '<style>#card{width:9px}</style><main><button id="card">Start</button></main>'
    )
  ])
  const button = live(page).locator('button')
  await button.click()
  await page.locator('[data-property="width"]').fill('132')
  await expect(page.locator('[data-property="width"]')).toHaveValue('132px')
  await page.getByLabel('元素结构操作').getByRole('button', { name: '复制' }).click()
  await expect(button).toHaveCount(2)
  await expect(button.last()).toHaveCSS('width', '132px')
  await page.getByTitle('撤销修改', { exact: true }).click()
  await expect(button).toHaveCount(1)
  await expect(button).toHaveCSS('width', '132px')
})

test('deleting sole root element in HTML succeeds freely and syntaxGate guards JSX/Vue slots', async ({
  page
}) => {
  const { deleteElement, duplicateElement } = await import('../src/web/elementOps')
  const { verifyFileSyntax } = await import('../src/web/syntaxGate')

  // 1) Unit checks for JSX conditional slot, bare return slot, and Vue empty template guard.
  const condTsx = `export const View = ({ ok }: { ok: boolean }) => (<div>{ok ? <span>Yes</span> : <b>No</b>}</div>)`
  const spanFrom = condTsx.indexOf('<span>')
  const condDeleted = deleteElement(
    condTsx,
    { tag: 'span', from: spanFrom, to: spanFrom + 6 },
    'src/View.tsx'
  )!
  expect(condDeleted).toContain('{ok ? null : <b>No</b>}')
  expect(verifyFileSyntax('src/View.tsx', condDeleted).ok).toBe(true)

  const bareTsx = `export default function Card() {\n  return <section className="card">Hi</section>\n}`
  const secFrom = bareTsx.indexOf('<section')
  const secTo = bareTsx.indexOf('>', secFrom) + 1
  const bareDup = duplicateElement(
    bareTsx,
    { tag: 'section', from: secFrom, to: secTo },
    'Card.tsx'
  )!
  expect(bareDup).toContain('<>')
  expect(verifyFileSyntax('Card.tsx', bareDup).ok).toBe(true)

  const vueSrc = `<template>\n  <main class="only">Hello</main>\n</template>\n<script setup lang="ts">\nconst x: number = 1\n</script>`
  const mainFrom = vueSrc.indexOf('<main')
  const mainTo = vueSrc.indexOf('>', mainFrom) + 1
  const vueDeleted = deleteElement(vueSrc, { tag: 'main', from: mainFrom, to: mainTo }, 'App.vue')!
  expect(vueDeleted).toContain('<!-- empty -->')
  expect(verifyFileSyntax('App.vue', vueDeleted).ok).toBe(true)

  // Verify syntaxGate rejects broken JSX/CSS cleanly.
  expect(verifyFileSyntax('Bad.tsx', 'export default () => (').ok).toBe(false)
  expect(verifyFileSyntax('bad.css', '.a { color: ').ok).toBe(false)

  // 2) E2E check: deleting the sole root element on an HTML page clears the canvas without blocking, and undoes cleanly.
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await upload(page).setInputFiles([
    file('index.html', '<!doctype html><body><main id="sole">Only card</main></body>')
  ])
  const sole = live(page).locator('#sole')
  await expect(sole).toBeVisible()
  await sole.click()
  await page.keyboard.press('Backspace')
  await expect(sole).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(sole).toBeVisible()
})
