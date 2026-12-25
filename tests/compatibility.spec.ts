import { test, expect, type Page } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { resolve } from 'node:path'

const canvas = (p: Page) => p.frameLocator('.livePaper iframe')
async function upload(p: Page, files: Record<string, string>) {
  const archive = zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))
  )
  await p
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'sample.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(archive)
    })
}
test.beforeEach(async ({ page }) => {
  await page.goto('/?lang=zh')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})

test('HTML idle sync preserves canvas, input geometry and focused file', async ({ page }) => {
  await upload(page, {
    'index.html':
      '<style>:root{--radius-m:6px;--radius-l:12px;}button{width:128px;border-radius:3px}</style><button>Save</button>'
  })
  const btn = canvas(page).locator('button')
  await btn.click()
  await btn.evaluate((el) => el.setAttribute('data-stamp', 'preserved'))
  const radius = page.locator('[data-property="border-radius"]')
  const y = async () => radius.evaluate((el) => el.getBoundingClientRect().top)
  const start = await y()
  await radius.evaluate((el) => el.focus({ preventScroll: true }))
  await expect(page.locator('.tokenPill')).toHaveCount(2)
  expect(await y()).toBe(start)
  await page
    .locator('[data-property="padding"]')
    .evaluate((el) => el.focus({ preventScroll: true }))
  await expect(page.locator('.tokenPill')).toHaveCount(0)
  expect(await y()).toBe(start)
  await radius.fill('17')
  await expect(radius).toHaveValue('17px')
  await expect(btn).toHaveCSS('border-radius', '17px')
  await page.locator('.modebar').getByText('分屏').click()
  await expect(btn).toHaveAttribute('data-stamp', 'preserved')
  const editor = page.locator('.cm-content')
  await expect(editor).toContainText('border-radius:17px')
  await radius.fill('23')
  await expect(editor).toContainText('border-radius:23px')
  await expect(radius).toBeFocused()
  await radius.fill('invalid')
  await page.waitForTimeout(700)
  await expect(editor).toContainText('border-radius:23px')
  await radius.press('Escape')
  await expect(btn).toHaveAttribute('data-stamp', 'preserved')
})

for (const [folder, selector] of [
  ['vue-trails', 'button'],
  ['react-notes', 'button.save']
]) {
  test(folder + ' folder import and visual edits with split source', async ({ page }) => {
    await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples', folder))
    await page.getByText('信任并预览').click()
    const button = canvas(page).locator(selector).first()
    await expect(button).toHaveCSS('border-radius', '12px')
    await button.click()
    await page.locator('.modebar').getByText('分屏').click()
    const tab = page.locator('.fileTabs .current')
    const component = await tab.innerText()
    if (folder === 'react-notes')
      await page.locator('.property').getByText('原规则', { exact: true }).click()
    const radius = page.locator('[data-property="border-radius"]')
    await radius.fill('27')
    await expect(radius).toHaveValue('27px')
    await expect(button).toHaveCSS('border-radius', '27px')
    await expect(page.locator('.draftSyncBar')).toContainText('已同步')
    await expect(tab).toHaveText(component)
    if (folder === 'vue-trails')
      await expect(page.locator('.cm-content')).toContainText('border-radius: 27px')
    else await expect(canvas(page).locator(selector).nth(1)).toHaveCSS('border-radius', '27px')
    await page.getByTitle('撤销代码修改').click()
    await expect(button).toHaveCSS('border-radius', '12px')
    await page.getByTitle('重做代码修改').click()
    await expect(button).toHaveCSS('border-radius', '27px')
    await expect(page.locator('.cm-content')).toContainText('border-radius: 27px')
  })
}

test('large runtime image is available to sandbox and inert canvas', async ({ page }) => {
  await upload(page, {
    'src/App.jsx': 'export default function App(){const img="/cover.svg";return <img src={img}/>}',
    'public/cover.svg':
      '<svg xmlns="http://www.w3.org/2000/svg" width="53" height="30">' +
      ' '.repeat(180000) +
      '</svg>'
  })
  await page.getByText('信任并预览').click()
  for (const frame of [page.frameLocator('.vueRuntime'), canvas(page)]) {
    await expect(frame.locator('img')).toHaveJSProperty('naturalWidth', 53)
  }
  await expect(canvas(page).locator('img')).toHaveAttribute('src', /^blob:/)
})

for (const [filename, reason] of [
  ['app/page.tsx', '服务端运行环境'],
  ['src/App.jsx', '预处理器']
]) {
  test(
    filename + ' offers local dev server before preview and avoids minified errors',
    async ({ page }) => {
      await upload(
        page,
        filename.endsWith('tsx')
          ? {
              'app/page.tsx':
                'import { headers } from "next/headers"; export default async function Page(){await headers();return <b>Server</b>}',
              'package.json': '{"dependencies":{"next":"16"}}'
            }
          : {
              'src/App.jsx':
                'import "./main.scss"; export default function App(){return <b>Sass</b>}',
              'src/main.scss': '$red:red;b{color:$red;}'
            }
      )
      await expect(page.getByLabel('项目导入诊断')).toContainText(reason)
      const bridge = page.getByRole('button', { name: '连接本地开发服务器' })
      await expect(bridge).toBeVisible()
      await page.getByText('信任并预览').click()
      await expect(page.locator('.vueProblem')).toContainText(reason)
      await bridge.click()
      await expect(page.getByLabel('桥接地址')).toBeFocused()
      await expect(page.getByLabel('桥接令牌')).toBeVisible()
    }
  )
}
