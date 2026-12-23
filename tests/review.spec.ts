import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.getByRole('button', { name: '项目中心' }).click()
  await page.getByRole('button', { name: '音乐播放器 · 设计示例' }).click()
  await expect(page.getByText('示例文件')).toBeVisible()
})
function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}
test('live HTML, side by side, wipe, diff and zoom', async ({ page }) => {
  await page.getByTitle('预览与对比').click()
  const frame = page.frameLocator('iframe')
  await expect(frame.getByText('Distant Peaks')).toBeVisible()
  await expect(frame.locator('img').nth(2)).toHaveJSProperty('complete', true)
  expect(
    await frame
      .locator('img')
      .nth(2)
      .evaluate((img) => (img as HTMLImageElement).naturalWidth)
  ).toBeGreaterThan(0)
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-same-origin')
  await button(page, '并排').click()
  const boards = page.locator('.paper')
  await expect(boards).toHaveCount(2)
  for (const width of [1390, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect
      .poll(async () => {
        const left = await boards.first().boundingBox(),
          right = await boards.last().boundingBox()
        return (
          !!left &&
          !!right &&
          left.x >= 0 &&
          left.x + left.width < right.x &&
          right.x + right.width <= width
        )
      })
      .toBe(true)
  }
  await page.setViewportSize({ width: 1390, height: 900 })
  await button(page, '滑动').click()
  await page.getByLabel('滑动对比位置').fill('66')
  await expect(page.locator('.live')).toHaveCSS('clip-path', /66%/)
  await button(page, '差异').click()
  await expect(page.locator('.heat canvas')).toBeVisible()
  await expect(page.locator('.ratio')).not.toContainText(' 0.00%')
  await page.getByLabel('容差', { exact: false }).fill('255')
  await expect(page.locator('.ratio')).toContainText(' 0.00%')
  await page.getByTitle('放大预览').click()
  await expect(page.getByTitle('原始尺寸')).toHaveText('125%')
  await page.getByTitle('适应窗口').click()
  await expect(page.getByTitle('原始尺寸')).toHaveText('100%')
  const download = page.waitForEvent('download')
  await button(page, '导出差异图').click()
  const data = await readFile(await (await download).path())
  expect(data.readUInt32BE(16)).toBe(336)
  expect(data.readUInt32BE(20)).toBe(568)
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toHaveCount(0)
})
test('same pixels, a known 25% change, 2x screenshots and recovery from size mismatch', async ({
  page
}) => {
  await page.getByTitle('预览与对比').click()
  await button(page, '并排').click()
  const source = page.locator('.paper canvas').first()
  const input = page.getByLabel('网页截图')
  async function upload(change = false, scale = 1) {
    const encoded = await source.evaluate(
      (el, { change, scale }) => {
        const design = el as HTMLCanvasElement
        const copy = document.createElement('canvas')
        copy.width = design.width * scale
        copy.height = design.height * scale
        const ctx = copy.getContext('2d')!
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(design, 0, 0, copy.width, copy.height)
        if (change) {
          ctx.fillStyle = 'black'
          ctx.fillRect(0, 0, copy.width / 4, copy.height)
        }
        return copy.toDataURL().split(',')[1]
      },
      { change, scale }
    )
    await input.setInputFiles({
      name: 'check.png',
      mimeType: 'image/png',
      buffer: Buffer.from(encoded, 'base64')
    })
    await expect(page.locator('.filename')).toHaveText('check.png')
    await button(page, '差异').click()
  }
  await upload()
  await page.getByLabel('容差').fill('0')
  await expect(page.locator('.ratio')).toHaveText('差异像素 0.00%')
  await page.getByTitle('移除截图，恢复 HTML 预览').click()
  await button(page, '并排').click()
  await upload(true, 2)
  await page.getByLabel('容差', { exact: false }).fill('0')
  await expect(page.locator('.ratio')).toHaveText('差异像素 25.00%')
  await page.locator('.heat').hover({ position: { x: 40, y: 40 } })
  await expect(page.locator('.probe code').last()).toHaveText('#000000')
  await input.setInputFiles({
    name: 'size.png',
    mimeType: 'image/png',
    buffer: await page.locator('.ratio').screenshot()
  })
  await expect(page.getByRole('alert')).toContainText('336 × 568')
  await expect(page.locator('.ratio')).toHaveText('差异像素 25.00%')
  await page.getByTitle('移除截图，恢复 HTML 预览').click()
  await expect(page.locator('.ratio')).not.toContainText('25.00%')
  await page.getByTitle('返回设计 (Esc)').click()
  await expect(page.getByText('示例文件')).toBeVisible()
})
test('nested layer, switching to the frame, and empty design', async ({ page }) => {
  await page.getByText('歌曲信息', { exact: true }).click()
  await page.getByTitle('预览与对比').click()
  await expect(page.locator('.dimensions')).toContainText('280 × 56')
  await page.getByLabel('预览图层').selectOption({ label: 'Music Player' })
  await expect(page.locator('.dimensions')).toContainText('336 × 568')
  await expect(page.frameLocator('iframe').getByText('NOW PLAYING')).toBeVisible()
  await page.getByTitle('返回设计 (Esc)').click()
  await page.getByTitle('新建设计').click()
  await page.getByTitle('预览与对比').click()
  await expect(page.locator('dialog')).toContainText('请先绘制')
})
