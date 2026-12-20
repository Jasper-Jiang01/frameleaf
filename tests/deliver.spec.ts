import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const paper = (p: Page) => p.frameLocator('.livePaper iframe')
const field = (p: Page, name: string) => p.locator('.property [data-property="' + name + '"]')

test('selectively keeps one of two edits in the same CSS file and exports a git-applyable .patch', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('示例文件')).toBeVisible({ timeout: 18000 })

  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/react-notes'))
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  // Edit 1: change .save border-radius from 12px -> 24px in src/styles.css.
  const firstButton = paper(page).locator('button.save').first()
  await expect(firstButton).toHaveCSS('border-radius', '12px')
  await firstButton.click()
  await page.locator('.property').getByText('原规则', { exact: true }).click()
  await field(page, 'border-radius').fill('24')
  await field(page, 'border-radius').press('Enter')
  await expect(firstButton).toHaveCSS('border-radius', '24px')

  // Edit 2: change .grid gap from 24px -> 16px in the SAME src/styles.css.
  await page.locator('.outlineList').getByText('.grid', { exact: true }).click()
  await field(page, 'gap').fill('16')
  await field(page, 'gap').press('Enter')
  await expect(paper(page).locator('.grid')).toHaveCSS('gap', '16px')

  // Quick breakpoint flip to Mobile and back to Desktop.
  await page.getByTitle('在桌面与手机断点间快速切换复核').click()
  await expect(page.getByLabel('视口宽度')).toHaveValue('390')
  await page.getByTitle('在桌面与手机断点间快速切换复核').click()
  await expect(page.getByLabel('视口宽度')).toHaveValue('1440')

  // Open changes dialog, switch to per-item selection, uncheck border-radius, keep ONLY gap, and export .patch.
  await page.locator('.statusbar').getByText('1 项变更').click()
  const dialog = page.locator('.changeDialog')
  await expect(dialog).toBeVisible()
  await dialog.getByText('按项筛选', { exact: true }).click()
  const checks = dialog.locator('.stepCheck input[type="checkbox"]')
  await expect(checks).toHaveCount(2)
  await checks.first().uncheck()

  const dl = page.waitForEvent('download')
  await dialog.getByText('导出补丁 (.patch)').click()
  const patchText = await readFile(await (await dl).path(), 'utf8')

  expect(patchText).toContain('diff --git a/src/styles.css b/src/styles.css')
  expect(patchText).toContain('-  gap: 24px;')
  expect(patchText).toContain('+  gap: 16px;')
  expect(patchText).not.toContain('border-radius: 24px')

  // Verify the exported patch applies cleanly on a fresh copy via real `git apply`.
  const work = await mkdtemp(join(tmpdir(), 'frameleaf-patch-'))
  try {
    await cp(resolve('examples/react-notes'), work, { recursive: true })
    const patchFile = join(work, 'changes.patch')
    await writeFile(patchFile, patchText, 'utf8')
    execFileSync('git', ['apply', '--check', patchFile], { cwd: work })
    execFileSync('git', ['apply', patchFile], { cwd: work })
    const originalCss = await readFile(resolve('examples/react-notes/src/styles.css'), 'utf8')
    const patchedCss = await readFile(join(work, 'src/styles.css'), 'utf8')
    expect(patchedCss).toBe(originalCss.replace('gap: 24px;', 'gap: 16px;'))
  } finally {
    await rm(work, { recursive: true, force: true })
  }
})
