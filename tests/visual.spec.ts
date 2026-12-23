import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'

const file = (name: string, text: string) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(text)
})
const live = (page: Page) => page.frameLocator('.livePaper iframe')
const input = (page: Page) => page.locator('input[type=file]').first()
const mode = (page: Page, name: string) =>
  page.locator('.modebar').getByText(name, { exact: true }).click()
const radius = (page: Page) => page.locator('[data-property="border-radius"]')
async function editRadius(page: Page) {
  await radius(page).fill('24')
  await radius(page).press('Enter')
  await expect(radius(page)).toHaveValue('24px')
}
async function visualOnly(page: Page) {
  await expect(page.locator('.studio.visual')).toBeVisible()
  await expect(page.locator('.codePane,.cm-editor,.handle')).toHaveCount(0)
}
test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})
test('designer can edit a real Vue folder, review, export and reopen without loading CodeMirror', async ({
  page
}) => {
  const codeRequests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('SourceEditor')) codeRequests.push(r.url())
  })
  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/vue-trails'))
  await visualOnly(page)
  await expect(page.locator('.vueRuntime')).toHaveCount(0)
  await page.getByText('信任并预览').click()
  const button = live(page).locator('button')
  await button.click()
  await expect(radius(page)).toHaveValue('12px')
  await editRadius(page)
  await expect(button).toHaveCSS('border-radius', '24px')
  await page.getByTitle('撤销修改').click()
  await expect(radius(page)).toHaveValue('12px')
  await page.getByTitle('重做修改').click()
  await expect(radius(page)).toHaveValue('24px')
  await page.getByText('查看修改').click()
  await expect(page.locator('.fileSummary')).toContainText('TrailCard.vue')
  await expect(page.locator('.fileSummary')).toContainText('圆角')
  await expect(page.locator('.fileSummary')).toContainText('12px → 24px')
  await expect(page.locator('.changes pre')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.getByText('导出 ZIP', { exact: true }).click()
  const buffer = await readFile(await (await download).path())
  const zip = unzipSync(buffer)
  const path = 'src/components/TrailCard.vue'
  const original = await readFile('examples/vue-trails/' + path, 'utf8')
  expect(strFromU8(zip[path])).toBe(original.replace('radius: 12px', 'radius: 24px'))
  for (const [name, bytes] of Object.entries(zip))
    if (name !== path)
      expect(Buffer.from(bytes)).toEqual(await readFile('examples/vue-trails/' + name))
  await page.keyboard.press('Escape')
  await input(page).setInputFiles({ name: 'edited.zip', mimeType: 'application/zip', buffer })
  await page.getByText('信任并预览').click()
  await expect(button).toHaveCSS('border-radius', '24px')
  await page.getByText('交互预览', { exact: true }).click()
  const save = page.frameLocator('.vueRuntime').locator('button')
  // The sandboxed runtime is scaled to fit. Click the rendered center in viewport coordinates.
  const frame = await page.locator('.vueRuntime').boundingBox()
  const { x, y } = await save.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return {
      x: (rect.left + rect.width / 2) / innerWidth,
      y: (rect.top + rect.height / 2) / innerHeight
    }
  })
  await page.mouse.click(frame!.x + frame!.width * x, frame!.y + frame!.height * y)
  await expect(save).toContainText('Saved')
  await visualOnly(page)
  expect(codeRequests).toEqual([])
})
test('select the parent, change external CSS and HTML, undo across files and modes', async ({
  page
}) => {
  const css = '/* preserve */\r\n.cta { border-radius: 12px; }\r\n'
  await input(page).setInputFiles([
    file(
      'index.html',
      '<link rel="stylesheet" href="site.css"><button class="cta"><span>Send</span></button>'
    ),
    file('site.css', css)
  ])
  await visualOnly(page)
  const button = live(page).locator('button')
  await button.locator('span').click()
  await page.locator('.trail').getByText('.cta').click()
  await editRadius(page)
  await expect(button).toHaveCSS('border-radius', '24px')
  await page.locator('.outlineList').getByText('Send').click()
  const content = page.getByLabel('文本内容', { exact: true })
  await content.fill('Sent')
  await content.press('Enter')
  await expect(button).toHaveText('Sent')
  await page.getByTitle('撤销修改').click()
  await expect(button).toHaveText('Send')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(button).toHaveCSS('border-radius', '12px')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(button).toHaveCSS('border-radius', '24px')
  await mode(page, '分屏')
  await expect(page.locator('.cm-content')).toContainText('24px')
  await page.getByTitle('重做代码修改').click()
  await expect(page.locator('.cm-content')).toContainText('Sent')
  await mode(page, '设计模式')
  await visualOnly(page)
  await expect(page.locator('.outlineList .selected')).toContainText('Sent')
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  const zip = unzipSync(await readFile(await (await download).path()))
  expect(strFromU8(zip['site.css'])).toBe(css.replace('12px', '24px'))
  expect(strFromU8(zip['index.html'])).toContain('<span>Sent</span>')
})
test('project center keeps independent drafts, resumes after reload and removes only the selected draft', async ({
  page
}) => {
  await mode(page, '设计模式')
  await page.getByText('Aurora · HTML').click()
  await visualOnly(page)
  await live(page).locator('button').click()
  await editRadius(page)
  await input(page).setInputFiles(file('second.html', '<p>Second project</p>'))
  await expect(live(page).locator('p')).toHaveText('Second project')
  await expect(page.getByText('网页已保存到本地')).toBeVisible()
  await page.reload()
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await mode(page, '设计模式')
  await expect(live(page).locator('p')).toHaveText('Second project')
  await page.getByTitle('项目中心').click()
  await page.locator('.recentItem').getByText('Aurora').click()
  await expect(live(page).locator('button')).toHaveCSS('border-radius', '24px')
  await page.getByTitle('项目中心').click()
  await page.getByTitle('删除本地草稿 second.html').click()
  await expect(page.locator('.recentItem')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await visualOnly(page)
})

test('upgrades the previous web draft, keeps its original and opens the selected declaration on demand', async ({
  page
}) => {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('frameleaf', 1)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('drafts', 'readwrite')
          const store = tx.objectStore('drafts')
          store.put(
            {
              entry: 'index.html',
              active: 'index.html',
              width: 800,
              height: 600,
              assets: [],
              sources: [
                {
                  path: 'index.html',
                  original: '<button>Initial</button>',
                  text: '<style>button {border-radius:12px}</style>\n<button>Draft</button>'
                }
              ]
            },
            'web-v1'
          )
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
        open.onerror = () => reject(open.error)
      })
  )
  await page.reload()
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
  await mode(page, '设计模式')
  await visualOnly(page)
  await live(page).getByText('Draft').click()
  await editRadius(page)
  await page.locator('.origin button').click()
  await expect(page.locator('.cm-activeLine').first()).toContainText('24px')
  await page.getByText('查看代码变更').click()
  await expect(page.locator('.removed')).toContainText('Initial')
  await page.keyboard.press('Escape')
  await mode(page, '设计模式')
  await page.getByTitle('撤销修改').click()
  await expect(radius(page)).toHaveValue('12px')
  await page.getByTitle('项目中心').click()
  await page.getByTitle('删除本地草稿 index.html').click()
  await expect(page.locator('.recentItem')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.surface')).toBeVisible()
})
