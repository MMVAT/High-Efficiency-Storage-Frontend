import { test, expect } from '@playwright/test'
import { PROXY, WSI_ID, mockWorkbench, wsiTask } from './workbench-fixture'

test.use({ reducedMotion: 'reduce' })
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

test('details expose task timestamps and copyable report identity', async ({ page, baseURL }) => {
  const created = '2026-09-26T08:00:00Z'
  const updated = '2026-09-26T08:03:12Z'
  const fixture = await mockWorkbench(page, baseURL, [wsiTask({ created_at: created, updated_at: updated })])
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(`${PROXY}#/wsi`)
  await page.getByRole('tab', { name: '详情', exact: true }).click()

  await expect(page.locator(`time[datetime="${created}"]`)).toHaveCount(1)
  await expect(page.locator(`time[datetime="${updated}"]`)).toHaveCount(1)
  await expect(page.locator('.rp-copy[aria-label="复制任务 ID"]')).toBeVisible()
  await expect(page.locator('.rp-copy[aria-label="复制质量与存储报告链接"]')).toBeVisible()
  await expect(page.getByText(`${PROXY}result/${WSI_ID}/metrics.json`, { exact: true })).toBeVisible()
  await page.getByRole('button', {name: '复制质量与存储报告链接'}).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`${PROXY}result/${WSI_ID}/metrics.json`, page.url()).href)
  const reportBox = await page.locator('.rp-report-link').boundingBox()
  expect(reportBox?.height).toBeLessThan(48)
  const snapshot = page.locator('.rp-json-details')
  await expect(snapshot.locator('.rp-json')).toBeHidden()
  await snapshot.locator('summary').click()
  await expect(snapshot.locator('.rp-json')).toBeVisible()
  await expect(snapshot.locator('.rp-json')).toContainText(WSI_ID)
  fixture.assertClean()
})

test('a downstream-only result offers its download without presenting it as a quality report', async ({page, baseURL}) => {
  const fixture = await mockWorkbench(page, baseURL, [wsiTask({results: {downstream_url: '/result/downstream.json'}})])
  await page.goto(`${PROXY}#/wsi`)
  await page.getByRole('tab', {name: '详情', exact: true}).click()
  await expect(page.getByRole('button', {name: '复制质量与存储报告链接'})).toHaveCount(0)
  await page.getByRole('tab', {name: /^文件/}).click()
  await expect(page.getByRole('link', {name: /下游分析结果/})).toHaveAttribute('href', `${PROXY}result/downstream.json`)
  fixture.assertClean()
})
