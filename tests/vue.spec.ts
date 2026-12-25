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
async function replace(p: Page, text: string) {
  await p.locator('.cm-content').click()
  await p.keyboard.press('ControlOrMeta+a')
  await p.keyboard.insertText(text)
}
async function download(p: Page) {
  const download = p.waitForEvent('download')
  await p.getByTitle('下载 Vue 工程 ZIP').click()
  return await readFile(await (await download).path())
}
async function upload(p: Page, buffer: Buffer) {
  await p
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'app.zip', mimeType: 'application/zip', buffer })
  await expect(p.locator('.studio.visual')).toBeVisible()
  await p.locator('.modebar').getByText('分屏').click()
}
test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })
})
test('folder import, router + Pinia, scoped writes, source edits, undo, export and reopen', async ({
  page
}) => {
  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/vue-trails'))
  await expect(page.locator('.vueTrust')).toBeVisible()
  await page.locator('.modebar').getByText('分屏').click()
  await expect(page.locator('.vueRuntime')).toHaveCount(0)
  await trust(page)
  const card = paper(page).locator('button')
  await expect(card).toHaveCSS('border-radius', '12px')
  expect(
    await paper(page)
      .locator('img')
      .evaluate((e) => (e as HTMLImageElement).naturalWidth)
  ).toBeGreaterThan(0)
  await page.locator('.outlineList').getByText('.save', { exact: true }).click()
  await expect(page.locator('.fileTabs .current')).toHaveText('TrailCard.vue')
  await expect(page.locator('.cm-activeLine').first()).toContainText('@click')
  await expect(page.locator('.property').getByLabel('文本内容')).toHaveCount(0)
  await enter(page, 'border-radius', '24')
  await expect(card).toHaveCSS('border-radius', '24px')
  await page.getByRole('button', { name: /^(同步到代码|定位修改)$/ }).click()
  await expect(page.locator('.cm-activeLine').first()).toContainText('border-radius: 24px')
  await page.getByTitle('撤销代码修改').click()
  await expect(field(page, 'border-radius')).toHaveValue('12px')
  await page.getByTitle('重做代码修改').click()
  await expect(field(page, 'border-radius')).toHaveValue('24px')
  const original = await readFile('examples/vue-trails/src/components/TrailCard.vue', 'utf8')
  const edited = original.replace('radius: 12px', 'radius: 32px')
  await replace(page, edited)
  await expect(field(page, 'border-radius')).toHaveValue('32px')
  await expect(card).toHaveCSS('border-radius', '32px')
  const zip = await download(page)
  const files = unzipSync(zip)
  expect(strFromU8(files['src/components/TrailCard.vue'])).toBe(edited)
  for (const name of [
    'index.html',
    'package.json',
    'vite.config.js',
    'src/lake.svg',
    'src/main.ts',
    'src/pages/Saved.vue'
  ]) {
    expect(Buffer.from(files[name])).toEqual(await readFile('examples/vue-trails/' + name))
  }
  await upload(page, zip)
  await trust(page)
  await expect(card).toHaveCSS('border-radius', '32px')
  await page.getByText('交互预览', { exact: true }).click()
  const app = page.frameLocator('.vueRuntime')
  await expect(page.locator('.vueRuntime')).toHaveAttribute('sandbox', 'allow-scripts')
  await app.locator('button').press('Enter')
  await expect(app.locator('button')).toContainText('Saved')
  await app.locator('a[href$="saved"]').press('Enter')
  await expect(app.locator('h1')).toHaveText('Saved trails')
  await expect(app.locator('p')).toHaveText('Lakeside trail')
  await page.getByText('返回选取', { exact: true }).click()
  await expect(page.locator('.vueBar')).toContainText('/saved')
  await expect(page.locator('.livePaper iframe')).toBeVisible()
  await paper(page).getByText('Saved trails').click()
  await expect(page.locator('.fileTabs .current')).toHaveText('Saved.vue')
  await enter(page, 'font-size', '36')
  await page.getByRole('button', { name: /^(同步到代码|定位修改)$/ }).click()
  await expect(page.locator('.fileTabs .current')).toHaveText('base.css')
  await expect(paper(page).locator('h1')).toHaveText('Saved trails')
  await expect(paper(page).locator('h1')).toHaveCSS('font-size', '36px')
  await expect(paper(page).locator('p')).toHaveText('Lakeside trail')
})
test('Vue zip, Options API, repeated instances, props, inline CSS and editable static text', async ({
  page
}) => {
  const files = {
    'site/src/App.vue': strToU8(
      '<script>import Item from "./Item.vue";export default {components:{Item}}</script><template><main><Item v-for="n in 2" :key="n" :n="n"/></main></template>'
    ),
    'site/src/Item.vue': strToU8(
      '<script setup lang="ts">defineProps<{ n:number }>()</script><template><article><i>{{n}}</i><b style="color:blue">Hello</b></article></template>'
    ),
    'site/.env.local': strToU8('private'),
    'site/node_modules/vue/index.js': strToU8('ignored'),
    'site/public/icon.png': new Uint8Array([12, 34]),
    'site/tsconfig.json': strToU8('{}')
  }
  await upload(page, Buffer.from(zipSync(files)))
  await trust(page)
  const bold = paper(page).locator('b')
  await expect(paper(page).locator('i')).toHaveText(['1', '2'])
  await bold.last().click()
  await expect(page.locator('.property')).toContainText('2 个实例')
  await expect(field(page, 'color')).toHaveValue('blue')
  await enter(page, 'color', 'red')
  await expect(bold.first()).toHaveCSS('color', 'rgb(255, 0, 0)')
  await expect(field(page, 'color')).toHaveValue('red')
  const text = page.locator('.property').getByLabel('文本内容')
  await text.fill('A & <B>')
  await text.press('Enter')
  await expect(bold).toHaveText(['A & <B>', 'A & <B>'])
  const out = unzipSync(await download(page))
  expect(Object.keys(out).sort()).toEqual([
    'public/icon.png',
    'src/App.vue',
    'src/Item.vue',
    'tsconfig.json'
  ])
  expect(strFromU8(out['src/Item.vue'])).toContain('<b style="color:red">A &amp; &lt;B&gt;</b>')
  expect(strFromU8(out['src/App.vue'])).toBe(strFromU8(files['site/src/App.vue']))
  await expect(page.getByText('网页已保存到本地')).toBeVisible()
  await page.reload()
  await page.locator('.modebar').getByText('分屏').click()
  await trust(page)
  await expect(bold.last()).toHaveText('A & <B>')
})
test('missing packages and invalid templates recover through isolated component preview', async ({
  page
}) => {
  await upload(
    page,
    Buffer.from(
      zipSync({
        'src/App.vue': strToU8('<template><h1>Root</h1></template>'),
        'src/main.js': strToU8("import something from 'custom-kit';console.log(something)"),
        'src/Badge.vue': strToU8('<template><button>Badge</button></template>')
      })
    )
  )
  await trust(page)
  await expect(page.locator('.vueProblem')).toContainText('custom-kit')
  await page.getByLabel('Vue 预览入口').selectOption('src/Badge.vue')
  await expect(paper(page).locator('button')).toHaveText('Badge')
  await replace(page, '<template><button>missing')
  await expect(page.locator('.vueProblem')).toContainText('Badge.vue')
  await replace(page, '<template><button>Restored</button></template>')
  await expect(paper(page).locator('button')).toHaveText('Restored')
  await page.getByTitle('运行网页').click()
  await expect(page.frameLocator('.runner iframe').locator('button')).toHaveText('Restored')
})

test('bundles an installed package locally, loads it only in preview and keeps it out of exports', async ({
  page
}, info) => {
  const { mkdir } = await import('node:fs/promises')
  const { execFileSync } = await import('node:child_process')
  const cwd = info.outputPath('dep')
  await mkdir(cwd, { recursive: true })
  execFileSync(process.execPath, [resolve('scripts/vue-deps.mjs'), resolve('.'), '@lucide/vue'], {
    cwd
  })
  const source =
    '<script setup>import { Heart } from "@lucide/vue"</script><template><button><Heart/>Save</button></template>'
  await upload(page, Buffer.from(zipSync({ 'App.vue': strToU8(source) })))
  await trust(page)
  await expect(page.locator('.vueProblem')).toContainText('@lucide/vue')
  await page.locator('.vueBar input[type=file]').setInputFiles(cwd + '/frameleaf-deps.json')
  await expect(paper(page).locator('button svg')).toBeVisible()
  const result = unzipSync(await download(page))
  expect(Object.keys(result)).toEqual(['App.vue'])
  expect(strFromU8(result['App.vue'])).toBe(source)
})
