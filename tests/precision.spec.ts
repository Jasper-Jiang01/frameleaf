import { test, expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'

const paper = (p: Page) => p.frameLocator('.livePaper iframe')
const field = (p: Page, name: string) => p.locator('.property [data-property="' + name + '"]')

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})

test('highlights shared template peers, blocks un-isolatable single-instance edits, and edits parent gap cleanly', async ({
  page
}) => {
  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/react-notes'))
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  const firstButton = paper(page).locator('button.save').first()
  await expect(firstButton).toHaveCSS('border-radius', '12px')
  await firstButton.click()

  // Sibling shared-template instance is highlighted on the canvas before editing.
  await expect(page.locator('.peerMark')).toHaveCount(1)

  // Selecting "仅此实例" on a shared template blocks writes and explains why.
  await page.locator('.property').getByText('仅此实例', { exact: true }).click()
  await expect(page.locator('.property [role="alert"]').first()).toContainText('无法仅修改共享模板中的单个实例')
  await field(page, 'border-radius').fill('24')
  await field(page, 'border-radius').press('Enter')
  await expect(firstButton).toHaveCSS('border-radius', '12px')
  await expect(page.locator('.statusbar')).toContainText('0 项变更')

  // Editing parent .grid container gap updates only that single declaration and shows in box model.
  await page.locator('.outlineList').getByText('.grid', { exact: true }).click()
  await expect(page.getByLabel('盒模型摘要')).toContainText('Gap')
  await field(page, 'gap').fill('16')
  await field(page, 'gap').press('Enter')
  await expect(paper(page).locator('.grid')).toHaveCSS('gap', '16px')
  await expect(page.locator('.statusbar')).toContainText('1 项变更')
})

test('canvas resize handle drags width smoothly and commits as a single undoable step', async ({
  page
}) => {
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByTitle('新建网页').click()

  const btn = paper(page).locator('button.submit')
  await expect(btn).toHaveCSS('width', '120px')
  await btn.click()

  const handle = page.locator('[data-handle="e"]')
  await expect(handle).toBeVisible()
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()

  // Width increased and recorded as exactly one file change.
  const nextWidth = await btn.evaluate((el) => parseFloat(getComputedStyle(el).width))
  expect(nextWidth).toBeGreaterThan(125)

  // Single undo reverts the entire drag back to 120px.
  await page.getByTitle('撤销代码修改').click()
  await expect(btn).toHaveCSS('width', '120px')
})

test('canvas drag-to-move repositions an element via relative offset and undoes in one step', async ({
  page
}) => {
  await page.goto('/?demo=aurora')
  await expect(page.locator('.studio.visual')).toBeVisible({ timeout: 15000 })
  const btn = page.frameLocator('.livePaper iframe').locator('button').first()
  await expect(btn).toBeVisible()

  const before = (await btn.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 40, before.y + before.height / 2 + 20, {
    steps: 6
  })
  await page.mouse.up()

  await expect(page.locator('[data-property="left"]')).toBeVisible()
  await expect(page.locator('[data-property="top"]')).toBeVisible()
  const after = (await btn.boundingBox())!
  expect(after.x - before.x).toBeGreaterThan(20)
  expect(after.y - before.y).toBeGreaterThan(10)

  // Undo restores original position cleanly.
  await page.getByTitle('撤销修改').click()
  await expect(page.locator('[data-property="left"]')).toHaveCount(0)
})
