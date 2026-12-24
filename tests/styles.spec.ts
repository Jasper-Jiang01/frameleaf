import { test, expect, type Page } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { readFile } from 'node:fs/promises'

const frame = (p: Page) => p.frameLocator('.livePaper iframe')
const field = (p: Page, name: string) => p.locator('.property [data-property="' + name + '"]')
const syncCode = (p: Page) => p.getByRole('button', { name: '同步到代码' }).click()
async function set(p: Page, name: string, value: string) {
  const input = field(p, name)
  await input.fill(value)
  await input.press('Enter')
}
async function load(p: Page, html: string, css?: string) {
  const files = [{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) }]
  if (css) files.push({ name: 'style.css', mimeType: 'text/css', buffer: Buffer.from(css) })
  await p.locator('input[type=file]').first().setInputFiles(files)
  await expect(p.locator('.studio.visual')).toBeVisible()
  await p.locator('.modebar').getByText('分屏').click()
}
test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})

test('split layer tree edits the actual CSS file and reflects manual edits, cancel, undo and redo', async ({
  page
}) => {
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('响应式示例').click()
  await page.getByTitle('切换属性栏').click()
  await page.locator('.outlineList').getByText('.like', { exact: true }).click()
  const button = frame(page).locator('button')
  const radius = field(page, 'border-radius')
  await expect(radius).toHaveValue('14px')
  await radius.fill('30')
  await expect(button).toHaveCSS('border-radius', '30px')
  await radius.press('Escape')
  await expect(button).toHaveCSS('border-radius', '14px')
  await set(page, 'border-radius', 'wrong')
  await expect(page.locator('.property [role=alert]')).toBeVisible()
  await expect(radius).toHaveValue('14px')
  await set(page, 'border-radius', '24')
  await syncCode(page)
  await expect(page.locator('.fileTabs .current')).toHaveText('style.css')
  await expect(page.locator('.cm-activeLine').first()).toContainText('border-radius: 24px')
  await expect(radius).toHaveValue('24px')
  await page.getByTitle('撤销代码修改').click()
  await expect(radius).toHaveValue('14px')
  await page.getByTitle('重做代码修改').click()
  await expect(radius).toHaveValue('24px')
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('.like { border-radius: 2rem; width: 50%; }')
  await expect(radius).toHaveValue('2rem')
  await expect(button).toHaveCSS('border-radius', '32px')
  await expect(field(page, 'width')).toHaveValue('50%')
  await page.locator('.property').getByLabel('布局', { exact: true }).selectOption('flex')
  await expect(button).toHaveCSS('display', 'flex')
  await syncCode(page)
  await expect(page.locator('.cm-content')).toContainText('display: flex')
})

test('shared selectors are isolated by default and explicitly editable, including important and text', async ({
  page
}) => {
  await load(
    page,
    '<link rel="stylesheet" href="style.css"><button class="btn">One</button><button class="btn">Two</button>',
    '.btn { color: blue !important; padding: 4px }'
  )
  const buttons = frame(page).locator('button')
  await buttons.first().click()
  await expect(page.locator('.hint')).toContainText('本页匹配 2 个')
  await set(page, 'color', 'red')
  await expect(buttons.first()).toHaveCSS('color', 'rgb(255, 0, 0)')
  await expect(buttons.last()).toHaveCSS('color', 'rgb(0, 0, 255)')
  await syncCode(page)
  await expect(page.locator('.cm-content')).toContainText('style="color: red !important;"')
  await set(page, 'color', 'green')
  await syncCode(page)
  await expect(page.locator('.cm-content')).toContainText('style="color: green !important;"')
  await buttons.last().click()
  await page.locator('.scopes').getByText('原规则').click()
  await set(page, 'padding', '8 16')
  await expect(buttons.first()).toHaveCSS('padding', '8px 16px')
  await expect(buttons.last()).toHaveCSS('padding', '8px 16px')
  await syncCode(page)
  await expect(page.locator('.cm-content')).toContainText('padding: 8px 16px')
  await buttons.first().click()
  await expect(page.locator('.scopes').getByText('自动')).toHaveAttribute('aria-pressed', 'true')
  const text = page.locator('.property').getByLabel('文本内容')
  await text.fill('A & <B>')
  await text.press('Enter')
  await expect(buttons.first()).toHaveText('A & <B>')
  await syncCode(page)
  await expect(page.locator('.cm-content')).toContainText('A &amp; &lt;B&gt;')
})

test('active media declaration in embedded CSS, inline override and clean ZIP', async ({
  page
}) => {
  await load(
    page,
    '<style>\r\n#title{width:80%;color:blue}\r\n@media(max-width:500px){ #title{width:60%} }</style>\r\n<h1 id="title">Preview</h1>'
  )
  await frame(page).locator('h1').click()
  await expect(field(page, 'width')).toHaveValue('80%')
  await page.getByTitle('Mobile', { exact: true }).click()
  await expect(field(page, 'width')).toHaveValue('60%')
  await set(page, 'width', '55%')
  await expect(field(page, 'width')).toHaveValue('55%')
  await page.getByTitle('Desktop', { exact: true }).click()
  await expect(field(page, 'width')).toHaveValue('80%')
  await page.locator('.scopes').getByText('仅此元素').click()
  await page.locator('.property').getByLabel('文字颜色取色').fill('#ffeedd')
  await expect(frame(page).locator('h1')).toHaveCSS('color', 'rgb(255, 238, 221)')
  const dl = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const zip = unzipSync(await readFile(await (await dl).path()))
  const exported = strFromU8(zip['index.html'])
  expect(exported).toContain('#title{width:80%;color:blue}')
  expect(exported).toContain('#title{width:55%}')
  expect(exported).toContain('style="color: #ffeedd;"')
  expect(exported).not.toMatch(/--fl-source-|data-fl-node/)
})

test('generated design layer accepts edits and keyboard history without leaving split view', async ({
  page
}) => {
  await page.getByRole('button', { name: '项目中心' }).click()
  await page.getByRole('button', { name: '音乐播放器 · 设计示例' }).click()
  await expect(page.getByText('示例文件')).toBeVisible()
  await page.locator('.modebar').getByText('分屏').click()
  const title = frame(page).getByText('Distant Peaks')
  await title.click()
  const size = field(page, 'font-size')
  const old = await size.inputValue()
  await set(page, 'font-size', '31')
  await expect(title).toHaveCSS('font-size', '31px')
  await expect(size).toHaveValue('31px')
  await size.press('ControlOrMeta+z')
  await expect(size).toHaveValue(old)
  await size.press('ControlOrMeta+Shift+z')
  await expect(size).toHaveValue('31px')
  await syncCode(page)
  await expect(page.locator('.cm-content')).toContainText('31px')
  await expect(page.getByText('网页已保存到本地')).toBeVisible()
  await page.reload()
  await page.locator('.modebar').getByText('分屏').click()
  await expect(title).toHaveCSS('font-size', '31px')
})

test('style navigation and edits preserve imported rules, variables and shorthand declarations', async ({
  page
}) => {
  await load(
    page,
    '<style>@import "style.css";</style><p id="caption">Caption</p>',
    ':root{--ink:#121212}\n@layer theme { #caption {color:var(--ink); font:600 14px/1.5 Arial !important} }'
  )
  const caption = frame(page).locator('#caption')
  await caption.click()
  await expect(field(page, 'color')).toHaveValue('var(--ink)')
  await field(page, 'color').focus()
  await page.locator('.property .origin button').click()
  await expect(page.locator('.fileTabs .current')).toHaveText('style.css')
  await expect(page.locator('.cm-activeLine').first()).toContainText('color:var(--ink)')
  await set(page, 'font-size', '19')
  await expect(caption).toHaveCSS('font-size', '19px')
  await expect(caption).toHaveCSS('font-weight', '600')
  await syncCode(page)
  await expect(page.locator('.cm-content')).toContainText(
    'font:600 14px/1.5 Arial !important; font-size: 19px !important;'
  )
  await expect(page.locator('.cm-content')).toContainText('color:var(--ink)')
})
