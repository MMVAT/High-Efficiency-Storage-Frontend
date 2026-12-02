import { test, expect } from '@playwright/test'
import { PROXY, mockWorkbench, patchTask } from './workbench-fixture'

test('loads and selects historical patch results when health is unavailable', async ({page, baseURL}) => {
  const fixture = await mockWorkbench(page, baseURL, [patchTask()])
  await page.route(`**${PROXY}health`, route => route.fulfill({status: 503}))
  await page.goto(`${PROXY}#/patch`)
  const task = page.locator('.task-list-items').getByRole('button', {name: /test-patch\.png/})
  await expect(task).toBeVisible()
  await expect(task).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.rp-metric').first()).toContainText('33.25')
  await expect(page.locator('.connection-banner')).toContainText('连接中断，正在重试。')
  fixture.assertClean()
})

test('reachable service reports model loading separately from online state', async ({ page, baseURL }) => {
  const fixture = await mockWorkbench(page, baseURL, [], { model_loaded: false, inference_status: 'loading' })
  await page.goto(`${PROXY}#/patch`)
  await expect(page.locator('.site-service')).toHaveAttribute('aria-label', '模型加载中')
  await expect(page.locator('.site-service')).toHaveClass(/site-service--loading/)
  fixture.assertClean()
})

for (const [status, label] of [['not_loaded', '服务在线 · 模型按需加载'], ['error', '模型加载失败'], ['ready', '推理就绪']] as const) {
  test(`reports ${status} separately from connectivity`, async ({page, baseURL}) => {
    await mockWorkbench(page, baseURL, [], {model_loaded: status === 'ready', inference_status: status})
    await page.goto(`${PROXY}#/patch`)
    await expect(page.locator('.site-service')).toHaveAttribute('aria-label', label)
  })
}
