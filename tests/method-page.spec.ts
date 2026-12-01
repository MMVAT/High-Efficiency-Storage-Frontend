import { test, expect, type Page } from '@playwright/test'
import { PROXY, mockWorkbench, patchTask } from './workbench-fixture'

async function readyMethod(page: Page) {
  await expect(page.getByRole('heading', { name: /让病理图像更轻/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: '共享编码器，两条输出路径', exact: true })).toBeVisible()
  await expect.poll(() => page.locator('.method-specimen img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
}

test('method page without tasks identifies its real WSI example and retains independent workbench entrances', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/method`)
  await readyMethod(page)
  const specimen = page.locator('.method-specimen')
  await expect(specimen).toContainText('真实 WSI 示例')
  await expect(specimen.locator('img')).toHaveAttribute('alt', /真实 H&E 全切片缩略图/)
  await expect(specimen.locator('img')).toHaveAttribute('src', /tcga-ew-a1pc-wsi.*\.jpg/)
  expect(fixture.requests.some(request => request.path.startsWith(`${PROXY}assets/`) && /tcga-ew-a1pc-wsi.*\.jpg/.test(request.path))).toBe(true)
  expect(fixture.requests.some(request => request.path.includes('/result/'))).toBe(false)
  await expect(page.locator('.workbench')).toHaveCount(0)

  await page.locator('.method-actions').getByRole('link', { name: '进入 Patch 工作台' }).click()
  await expect(page).toHaveURL(new RegExp(`${PROXY}#/patch$`))
  await expect(page.getByRole('tab', { name: 'Patch 实验', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '方法介绍', exact: true }).click()
  await readyMethod(page)
  await page.locator('.method-actions').getByRole('link', { name: 'WSI 任务', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${PROXY}#/wsi$`))
  await expect(page.getByRole('tab', { name: 'WSI 任务', exact: true })).toHaveAttribute('aria-selected', 'true')
  expect(fixture.requests.filter(request => request.method === 'POST'), 'browsing methods must not submit an inference job').toEqual([])
  fixture.assertClean()
  await page.unrouteAll({ behavior: 'wait' })
})

test('public method page uses its public WSI specimen even when a private task exists', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await mockWorkbench(page, baseURL, [patchTask()])
  await page.goto(`${PROXY}#/method`)
  await readyMethod(page)
  const specimen = page.locator('.method-specimen')
  await expect(specimen).toContainText('真实 WSI 示例')
  await expect(specimen.locator('img')).toHaveAttribute('src', /tcga-ew-a1pc-wsi.*\.jpg/)
  expect(fixture.requests.some(request => request.path.includes('/result/'))).toBe(false)
  fixture.assertClean()
  await page.unrouteAll({ behavior: 'wait' })
})
