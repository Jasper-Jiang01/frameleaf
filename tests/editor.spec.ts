import { test, expect } from '@playwright/test'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { readFile } from 'node:fs/promises'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => console.error(err))
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})

async function openDesignSample(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '项目中心' }).click()
  await page.getByRole('button', { name: '音乐播放器 · 设计示例' }).click()
  await expect(page.getByText('示例文件')).toBeVisible()
}

test('sample, inspector, history, draft and .fig round trip', async ({ page }) => {
  await expect(page.getByText('当前页面还没有图层')).toBeVisible()
  await expect(page.getByLabel('文件名')).toHaveValue('未命名')
  await openDesignSample(page)
  const width = page.getByLabel('width', { exact: true })
  await expect(width).toHaveValue('336')
  await width.fill('401')
  await width.blur()
  await expect(width).toHaveValue('401')
  await page.getByTitle('撤销 ⌘Z').click()
  await expect(width).toHaveValue('336')
  await page.getByTitle('重做 ⇧⌘Z').click()
  await expect(width).toHaveValue('401')
  await expect(page.getByText('已保存到本地')).toBeVisible()
  await page.reload()
  await page.getByText('Music Player', { exact: true }).click()
  await expect(width).toHaveValue('401')
  const saved = page.waitForEvent('download')
  await page.getByText('下载设计').click()
  const data = await readFile(await (await saved).path())
  await page.getByTitle('新建设计').click()
  await expect(page.getByText('当前页面还没有图层')).toBeVisible()
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'music.fig', mimeType: 'application/octet-stream', buffer: data })
  await page.getByText('Music Player', { exact: true }).click()
  await expect(width).toHaveValue('401')
  await expect(page.getByLabel('文件名')).toHaveValue('music')
})

test('draw and generate HTML, React, Vue archives', async ({ page }) => {
  await page.getByTitle('新建设计').click()
  await page.getByTitle('矩形 R').click()
  await page.mouse.move(440, 235)
  await page.mouse.down()
  await page.mouse.move(650, 355, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByLabel('width', { exact: true })).toHaveValue('210')
  await page.getByText('生成代码', { exact: true }).click()
  for (const [key, ext] of [
    ['HTML', '.html'],
    ['React', '.tsx'],
    ['Vue', '.vue']
  ]) {
    await page.getByText(key, { exact: true }).click()
    await expect(page.locator('pre')).toContainText(/div|210/)
    const download = page.waitForEvent('download')
    await page.getByText('下载源码 ZIP').click()
    const files = unzipSync(await readFile(await (await download).path()))
    expect(Object.keys(files).some((path) => path.endsWith(ext))).toBe(true)
  }
})

test('SVG insertion and invalid document preserve the design', async ({ page }) => {
  await openDesignSample(page)
  const picker = page.locator('input[type=file]').first()
  await picker.setInputFiles({
    name: 'art.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="red"/></svg>'
    )
  })
  await expect(page.getByRole('status')).toContainText('已导入')
  await picker.setInputFiles({
    name: 'broken.fig',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('broken')
  })
  await expect(page.getByRole('status')).toContainText('导入失败')
  await expect(page.getByText('Music Player', { exact: true })).toBeVisible()
})

test('open minimal pen and Sketch archives and insert a bitmap', async ({ page }) => {
  const input = page.locator('input[type=file]').first()
  const frame = { x: 0, y: 0, width: 320, height: 240 }
  const pen = {
    version: '2.9',
    children: [
      { type: 'frame', id: 'hero', name: 'Pen Frame', ...frame, fill: '#3366ff', children: [] }
    ]
  }
  await input.setInputFiles({
    name: 'test.pen',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(pen))
  })
  await expect(page.getByRole('button', { name: 'Pen Frame' })).toBeVisible()
  const json = (data: unknown) => strToU8(JSON.stringify(data))
  const sketch = zipSync({
    'meta.json': json({ version: 136 }),
    'document.json': json({ pages: [{ _ref: 'pages/demo' }] }),
    'pages/demo.json': json({
      _class: 'page',
      do_objectID: 'DEMO',
      name: 'Demo',
      frame,
      layers: [
        {
          _class: 'artboard',
          do_objectID: 'BOARD',
          name: 'Sketch Frame',
          frame,
          layers: [],
          isVisible: true
        }
      ]
    })
  })
  await input.setInputFiles({
    name: 'test.sketch',
    mimeType: 'application/zip',
    buffer: Buffer.from(sketch)
  })
  await expect(page.getByText('Sketch Frame', { exact: true })).toBeVisible()
  const buffer = await page.locator('.brand').screenshot()
  await input.setInputFiles({ name: 'brand.png', mimeType: 'image/png', buffer })
  await expect(page.getByRole('status')).toContainText('已导入 brand.png')
})

test('live code follows selection and contains sample artwork', async ({ page }) => {
  await openDesignSample(page)
  await page.getByText('生成代码', { exact: true }).click()
  await expect(page.locator('pre')).toContainText('Distant Peaks')
  const download = page.waitForEvent('download')
  await page.getByText('下载源码 ZIP').click()
  const files = unzipSync(await readFile(await (await download).path()))
  expect(Object.keys(files).some((name) => name.startsWith('assets/'))).toBeTruthy()
  await page.getByText('播放控制', { exact: true }).click()
  await expect(page.locator('pre')).toBeVisible()
  await expect(page.locator('pre')).not.toContainText('Distant Peaks')
})
