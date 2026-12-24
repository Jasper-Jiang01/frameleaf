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
  await expect(page.locator('.property [role="alert"]').first()).toContainText(
    '无法仅修改共享模板中的单个实例'
  )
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
  const html = `<!doctype html><style>button.submit{width:120px;height:40px;background:#4f46e5;color:#fff;border:0;border-radius:8px;}</style><button class="submit">提交</button>`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) }])
  await page.locator('.modebar').getByText('分屏').click()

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

test('BUG-05 & BUG-06: horizontal drag neutralizes dormant static top offset and pointercancel aborts move cleanly', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  const html = `<!doctype html>
<style>
  body { padding: 90px }
  #target {
    display: block;
    width: 180px;
    height: 75px;
    background: orange;
    font-size: 18px;
    top: 60px;
  }
</style>
<div id="target">Hello</div>`
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) }])
  await page.locator('.modebar').getByText('设计').click()

  const target = page.frameLocator('.livePaper iframe').locator('#target')
  await expect(target).toBeVisible()
  const before = (await target.boundingBox())!

  // BUG-06: pointercancel during drag must abort cleanly with zero edits even if pointerup follows.
  await target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    el.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: cx,
        clientY: cy,
        button: 0,
        pointerId: 7
      })
    )
    el.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: cx + 35,
        clientY: cy,
        pointerId: 7
      })
    )
    el.dispatchEvent(
      new PointerEvent('pointercancel', {
        bubbles: true,
        clientX: cx + 35,
        clientY: cy,
        pointerId: 7
      })
    )
    el.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, clientX: cx + 35, clientY: cy, pointerId: 7 })
    )
  })
  await expect(page.locator('.statusbar')).toContainText('0 项变更')
  const afterCancel = (await target.boundingBox())!
  expect(Math.abs(afterCancel.x - before.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(afterCancel.y - before.y)).toBeLessThanOrEqual(1)

  // BUG-05: horizontal-only drag on static element with dormant `top: 60px` must NOT jump vertically.
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 35, before.y + before.height / 2, {
    steps: 5
  })
  await page.mouse.up()
  await expect(page.locator('[data-property="left"]')).toBeVisible()
  const afterMove = (await target.boundingBox())!
  expect(afterMove.x - before.x).toBeGreaterThan(20)
  expect(Math.abs(afterMove.y - before.y)).toBeLessThanOrEqual(2)
})

test('BUG-08: isolate guard prevents double-click inline text edit from leaving stale text on canvas', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await page.locator('.modebar').getByText('分屏').click()

  const { zipSync, strToU8 } = await import('fflate')
  const archive = zipSync({
    'package.json': strToU8(
      JSON.stringify({ name: 'bug08', dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' } })
    ),
    'index.html': strToU8(
      '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>'
    ),
    'src/main.tsx': strToU8(
      "import { createRoot } from 'react-dom/client'\nimport App from './App'\ncreateRoot(document.getElementById('root')!).render(<App />)\n"
    ),
    'src/App.tsx': strToU8(
      'function Card() { return <button className="save">Like note</button> }\nexport default function App() { return <main><Card /><Card /></main> }\n'
    )
  })
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'bug08.zip', mimeType: 'application/zip', buffer: Buffer.from(archive) })
  await page.getByText('信任并预览').click()

  const btn = page.frameLocator('.livePaper iframe').locator('button.save').first()
  await expect(btn).toHaveText('Like note')
  await btn.click()
  await page.locator('.property').getByText('仅此实例', { exact: true }).click()

  // Attempt double-click inline text edit under isolate mode -> blocked, canvas stays "Like note".
  await btn.dblclick()
  await page.keyboard.type('Modified')
  await page.keyboard.press('Enter')
  await expect(page.locator('.toast')).toContainText('无法单独隔离')
  await expect(btn).toHaveText('Like note')
  await expect(page.locator('.statusbar')).toContainText('0 项变更')
})
