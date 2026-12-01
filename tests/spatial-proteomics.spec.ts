import { test, expect } from '@playwright/test'
import { PROXY, mockWorkbench } from './workbench-fixture'

test('spatial page shows the server capability contract', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/spatial`)

  await expect(page.getByRole('heading', { name: '把蛋白表达放回组织空间。' })).toBeVisible()
  await expect(page.locator('.spatial-page')).toHaveAttribute('data-inference-ready', 'false')
  await expect(page.getByTestId('spatial-capability-message')).toHaveText('空间蛋白能力已登记，等待实验平台和模型接入。')
})
