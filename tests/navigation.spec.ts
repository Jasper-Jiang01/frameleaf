import { test, expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
const live = (page: Page) => page.frameLocator('.livePaper iframe')
const tree = (page: Page) => page.locator('.outlineList')
const upload = (page: Page) => page.locator('input[type=file]').first()
const html = async (page: Page, source: string) => {
  await upload(page).setInputFiles({
    name: 'index.html',
    mimeType: 'text/html',
    buffer: Buffer.from(source)
  })
  await expect(page.locator('.studio.visual')).toBeVisible()
}
test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})
test('fold, search with context, keyboard traversal and reveal from the canvas', async ({
  page
}) => {
  await html(
    page,
    '<main><section class="cart"><button class="buy">Buy now</button><i>Details</i></section><footer>Footer</footer></main>'
  )
  const list = tree(page)
  await page.getByTitle('折叠全部').click()
  await expect(list.getByRole('treeitem')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+Shift+f')
  const search = page.getByLabel('搜索图层')
  await expect(search).toBeFocused()
  await search.fill('.BUY')
  await expect(list.getByRole('treeitem')).toHaveCount(3)
  await expect(list).not.toContainText('Footer')
  await search.press('Enter')
  await expect(page.locator('.elementName')).toContainText('Buy now')
  await search.fill('nothing')
  await expect(list).toContainText('没有匹配项')
  await live(page).getByText('Details').click()
  await expect(search).toHaveValue('')
  await expect(list.locator('.selected')).toContainText('Details')
  await page.getByTitle('折叠 .cart').click()
  await expect(list.getByText('Details')).toHaveCount(0)
  await page.getByTitle('定位选中图层').click()
  const details = list.locator('.selected')
  await details.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(page.locator('.elementName')).toContainText('Buy now')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Space')
  await expect(page.locator('.elementName')).toContainText('.cart')
  await expect(page.locator('.codePane')).toHaveCount(0)
})
test('hover is transient, scaled outlines follow scrolling and ancestors can be selected', async ({
  page
}) => {
  await html(
    page,
    '<main style="padding-top:1100px"><button id="action" style="width:230px;height:64px"><span>Save</span></button></main>'
  )
  const list = tree(page)
  await list.getByText('Save').click()
  await expect(page.locator('.elementName')).toContainText('Save')
  await list.getByText('#action').hover()
  await expect(page.locator('.hoverMark')).toContainText('#action')
  await expect(list.locator('.selected')).toContainText('Save')
  const label = live(page).getByText('Save')
  await label.click({ modifiers: ['Alt'] })
  await expect(page.locator('.elementName')).toContainText('#action')
  await expect(page.locator('.sizeBadge')).toHaveText('230 × 64')
  await page.keyboard.press('Enter')
  await expect(list.locator('.selected')).toContainText('Save')
  await page.keyboard.press('Escape')
  await expect(list.locator('.selected')).toContainText('#action')
  await label.hover()
  await expect(list.locator('.linked')).toContainText('Save')
  await expect(page.locator('.hoverMark')).toHaveText('Save')
  await expect(page.locator('.elementName')).toContainText('#action')
  await page.getByTitle('Tablet', { exact: true }).click()
  await list.getByText('#action').click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const f = document.querySelector<HTMLIFrameElement>('.livePaper iframe')!
        const b = f.contentDocument!.getElementById('action')!.getBoundingClientRect()
        const box = f.getBoundingClientRect(),
          scale = box.width / f.clientWidth
        const mark = document.querySelector('.mark')!.getBoundingClientRect()
        return Math.max(
          Math.abs(mark.y - box.y - b.y * scale),
          Math.abs(mark.x - box.x - b.x * scale),
          Math.abs(mark.width - b.width * scale)
        )
      })
    )
    .toBeLessThan(1)
})
test('context menu selects a covered element and exports only the intended change', async ({
  page
}) => {
  const source =
    '<main style="position:relative"><button style="width:200px;height:80px">Covered</button><div style="position:absolute;inset:0;width:200px">Overlay</div></main>'
  await html(page, source)
  await live(page).getByText('Overlay').click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu).toContainText('Covered')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await live(page).getByText('Overlay').click({ button: 'right' })
  await menu.getByText('Covered').click()
  await expect(tree(page).locator('.selected')).toContainText('Covered')
  const field = page.getByLabel('文本内容', { exact: true })
  await field.fill('Updated')
  await field.press('Enter')
  await expect(live(page).locator('button')).toHaveText('Updated')
  const download = page.waitForEvent('download')
  await page.getByTitle('下载网页 ZIP').click()
  const files = unzipSync(await readFile(await (await download).path()))
  expect(strFromU8(files['index.html'])).toBe(source.replace('Covered', 'Updated'))
})
test('Vue component path includes a wrapper-only route and follows route changes', async ({
  page
}) => {
  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/vue-trails'))
  await page.getByText('信任并预览').click()
  await live(page).locator('button').click()
  const owners = page.getByLabel('组件路径')
  await expect(owners.locator('button[aria-current]')).toHaveText(['App', 'Explore', 'TrailCard'])
  await page.locator('.treeHead').getByText('组件').click()
  const list = tree(page)
  await expect(list.getByRole('treeitem')).toHaveCount(3)
  await expect(list.locator('.selected')).toContainText('TrailCard')
  await page.getByLabel('搜索组件').fill('components/TrailCard')
  await expect(list).toContainText('Explore')
  await list.getByText('Explore').click()
  await expect(owners.locator('[aria-current=true]')).toHaveText('Explore')
  await expect(page.locator('.elementName')).toContainText('.card')
  await page.getByTitle('聚焦组件图层').click()
  await expect(page.getByTitle('退出组件聚焦')).toContainText('Explore')
  await expect(list).not.toContainText('导航')
  await expect(list).toContainText('Save trail')
  await page.getByTitle('退出组件聚焦').click()
  await expect(list).toContainText('导航')
  await page.locator('.treeHead').getByText('组件').click()
  await owners.getByText('App').click()
  await expect(page.locator('.trail [aria-current=true]')).toHaveText('页面')
  await page.getByText('交互预览', { exact: true }).click()
  await page.frameLocator('.vueRuntime').getByText('Saved', { exact: true }).press('Enter')
  await expect(page.locator('.vueBar')).toContainText('/saved')
  await page.getByText('返回选取', { exact: true }).click()
  await live(page).locator('h1').click()
  await expect(owners.locator('button[aria-current]')).toHaveText(['App', 'Saved'])
  await expect(list).not.toContainText('Explore')
  await list.getByText('Saved', { exact: true }).dblclick()
  await expect(page.getByTitle('退出组件聚焦')).toContainText('Saved')
  await expect(list.getByRole('treeitem')).toHaveCount(2)
  await expect(list).toContainText('Your collection is empty.')
  await live(page).getByText('Trailnotes', { exact: false }).click()
  await expect(page.getByTitle('退出组件聚焦')).toHaveCount(0)
  await expect(page.locator('.codePane')).toHaveCount(0)
})
test('repeated component navigation retains the keyed instance on reorder and warns about shared edits', async ({
  page
}) => {
  const app =
    '<script setup>import {ref} from "vue";import Card from "./Card.vue";const items=ref(["First","Second"])</script><template><main><button @click="items.reverse()">Reverse</button><Card v-for="name in items" :key="name" :name="name"/></main></template>'
  const card =
    '<script setup>defineProps(["name"])</script><template><article><b>{{ name }}</b></article></template><style scoped>b{font-size:16px}</style>'
  await upload(page).setInputFiles({
    name: 'repeat.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'App.vue': strToU8(app), 'Card.vue': strToU8(card) }))
  })
  await page.getByText('信任并预览').click()
  await live(page).getByText('First').click()
  await expect(page.locator('.instanceNav')).toContainText('1 / 2')
  await page.getByTitle('下一个实例').click()
  await expect(page.locator('.elementName')).toContainText('Second')
  await expect(page.locator('.hint').first()).toContainText('2 个实例')
  await page.getByText('交互预览', { exact: true }).click()
  await page.frameLocator('.vueRuntime').getByText('Reverse').press('Enter')
  await expect(tree(page).getByRole('treeitem').nth(3)).toContainText('Second')
  await page.getByText('返回选取', { exact: true }).click()
  await expect(page.locator('.elementName')).toContainText('Second')
  await expect(page.locator('.instanceNav')).toContainText('1 / 2')
  await page.getByTitle('聚焦组件图层').click()
  await expect(tree(page)).toContainText('Second')
  await expect(tree(page)).not.toContainText('First')
  await page.getByTitle('上一个实例').click()
  await expect(page.getByTitle('退出组件聚焦')).toHaveCount(0)
  await page.getByTitle('下一个实例').click()
  await page.locator('.scopes').getByText('共享样式').click()
  const size = page.locator('[data-property="font-size"]')
  await size.fill('20')
  await size.press('Enter')
  await expect(live(page).getByText('Second')).toHaveCSS('font-size', '20px')
  await expect(live(page).getByText('First')).toHaveCSS('font-size', '20px')
  await expect(page.locator('.elementName')).toContainText('Second')
  await page.locator('.treeHead').getByText('组件').click()
  await expect(tree(page).getByText('Card', { exact: true })).toHaveCount(2)
  const download = page.waitForEvent('download')
  await page.getByTitle('下载 Vue 工程 ZIP').click()
  const files = unzipSync(await readFile(await (await download).path()))
  expect(strFromU8(files['App.vue'])).toBe(app)
  expect(strFromU8(files['Card.vue'])).toBe(card.replace('16px', '20px'))
  await page.getByTitle('撤销修改').click()
  await expect(size).toHaveValue('16px')
  await page.locator('.scopes').getByText('自动').click()
  await size.fill('19')
  await size.press('Enter')
  await expect(live(page).getByText('Second')).toHaveCSS('font-size', '19px')
  await expect(page.locator('.elementName')).toContainText('Second')
  const secondDownload = page.waitForEvent('download')
  await page.getByTitle('下载 Vue 工程 ZIP').click()
  const after = unzipSync(await readFile(await (await secondDownload).path()))
  expect(strFromU8(after['Card.vue'])).toBe(card.replace('<b>', '<b style="font-size: 19px;">'))
})
test('a nested scroll panel keeps its selection and position through an edit and undo', async ({
  page
}) => {
  await html(
    page,
    '<section style="overflow:auto;height:150px"><div style="height:700px"></div><button id="save" class="btn accent">Save</button></section>'
  )
  await page.getByLabel('搜索图层').fill('.accent')
  await tree(page).getByText('Save', { exact: true }).click()
  const panel = live(page).locator('section')
  const offset = await panel.evaluate((el) => el.scrollTop)
  expect(offset).toBeGreaterThan(500)
  const radius = page.locator('[data-property="border-radius"]')
  await radius.fill('18')
  await radius.press('Enter')
  await expect(live(page).getByText('Save')).toHaveCSS('border-radius', '18px')
  await expect(panel).toHaveJSProperty('scrollTop', offset)
  await page.getByTitle('撤销修改').click()
  await expect(radius).not.toHaveValue('18px')
  await expect(panel).toHaveJSProperty('scrollTop', offset)
  await expect(tree(page).locator('.selected')).toContainText('Save')
})
