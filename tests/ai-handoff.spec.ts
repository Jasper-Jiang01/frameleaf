import { test, expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'

const paper = (p: Page) => p.frameLocator('.livePaper iframe')

test('generates structured AI handoff prompt with source location, component path, snippet, and acceptance checklist', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByText('空白项目')).toBeVisible({ timeout: 18000 })

  await page.locator('input[webkitdirectory]').setInputFiles(resolve('examples/react-notes'))
  await page.locator('.modebar').getByText('分屏').click()
  await page.getByText('信任并预览').click()

  await paper(page).locator('button.save').first().click()
  await page.locator('.bottomControl').getByText('AI 协同').click()

  const dialog = page.getByRole('dialog', { name: 'AI 协同与验收' })
  await expect(dialog).toBeVisible()

  await dialog.getByLabel('新需求描述').fill('当点赞数为 0 时显示提示文案，点赞后隐藏')
  await dialog.getByLabel('添加验收项').fill('取消点赞后恢复提示')
  await dialog.getByRole('button', { name: '添加' }).click()
  await dialog.locator('.aiChecklist input[type="checkbox"]').first().check()

  const preview = dialog.getByLabel('AI 上下文预览')
  await expect(preview).toContainText('当点赞数为 0 时显示提示文案，点赞后隐藏')
  await expect(preview).toContainText('src/components/NoteCard.tsx')
  await expect(preview).toContainText('App → NoteCard')
  await expect(preview).toContainText('当前页面有 2 个实例共用此模板')
  await expect(preview).toContainText('- [x] 空状态 / 初始状态显示正常')
  await expect(preview).toContainText('- [ ] 取消点赞后恢复提示')
  await expect(preview).toContainText('onClick')
})
