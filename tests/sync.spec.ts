import { test, expect, type Page } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const paper = (p: Page) => p.frameLocator('.livePaper iframe')
const field = (p: Page, name: string) => p.locator('.property [data-property="' + name + '"]')

test('three-way sync preserves colleague logic, flags spacing conflict, keeps non-conflicting color edit, and rebases .patch', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('示例文件')).toBeVisible({ timeout: 18000 })

  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/react-notes'))
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  // Designer edits 1) .grid gap 24px -> 16px, and 2) .save background #12634e -> #087e72.
  await page.locator('.outlineList').getByText('.grid', { exact: true }).click()
  await field(page, 'gap').fill('16')
  await field(page, 'gap').press('Enter')
  await expect(paper(page).locator('.grid')).toHaveCSS('gap', '16px')

  const firstButton = paper(page).locator('button.save').first()
  await firstButton.click()
  await page.locator('.property').getByText('原规则', { exact: true }).click()
  await field(page, 'background-color').fill('#087e72')
  await field(page, 'background-color').press('Enter')
  await expect(firstButton).toHaveCSS('background-color', 'rgb(8, 126, 114)')

  // Colleague / Codex produces v2 of react-notes:
  // - Changed .grid gap to 20px (conflicts with designer's 16px)
  // - Added new business logic comment & subtitle in src/App.tsx
  // - Left .save background untouched (#12634e)
  const files: Record<string, Uint8Array> = {}
  for (const rel of [
    'package.json',
    'index.html',
    'src/main.tsx',
    'src/App.tsx',
    'src/components/NoteCard.tsx',
    'src/styles.css'
  ]) {
    let content = await readFile(resolve('examples/react-notes', rel), 'utf8')
    if (rel === 'src/styles.css') content = content.replace('gap: 24px;', 'gap: 20px;')
    if (rel === 'src/App.tsx') {
      content =
        '// Colleague feature: v2 business logic\n' +
        content.replace('Local visual editing sample', 'v2 synced workspace')
    }
    files[rel] = strToU8(content)
  }
  const v2Zip = Buffer.from(zipSync(files))

  // Trigger sync with the updated v2 ZIP.
  await page
    .locator('.bottomControl input[type=file]')
    .setInputFiles({ name: 'react-notes-v2.zip', mimeType: 'application/zip', buffer: v2Zip })

  const dialog = page.getByRole('dialog', { name: '同步新版工程' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('1 处冲突')
  await expect(dialog.locator('.conflictCard')).toContainText('gap: 20px;')
  await expect(dialog.locator('.conflictCard')).toContainText('gap: 16px;')

  // Keep default "保留新版" (20px) and confirm merge.
  await dialog.getByText('确认合并到最新基线').click()
  await expect(dialog).toBeHidden()

  // Verify colleague's new App.tsx logic, colleague's 20px gap, AND designer's non-conflicting color edit all survived!
  await expect(paper(page).locator('.subtitle')).toHaveText('React 19 · v2 synced workspace')
  await expect(paper(page).locator('.grid')).toHaveCSS('gap', '20px')
  await expect(paper(page).locator('button.save').first()).toHaveCSS(
    'background-color',
    'rgb(8, 126, 114)'
  )

  // Second-round .patch must be based on the latest v2 baseline: ONLY the color edit, ZERO gap or App.tsx changes!
  await page.locator('.statusbar').getByText('1 项变更').click()
  const dl = page.waitForEvent('download')
  await page.locator('.changeDialog').getByText('导出补丁 (.patch)').click()
  const patchText = await readFile(await (await dl).path(), 'utf8')

  expect(patchText).toContain('diff --git a/src/styles.css b/src/styles.css')
  expect(patchText).toContain('-  background: #12634e;')
  expect(patchText).toContain('+  background: #087e72;')
  expect(patchText).not.toContain('gap: 16px')
  expect(patchText).not.toContain('App.tsx')
})
