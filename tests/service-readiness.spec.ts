import { test, expect } from '@playwright/test'
import { PROXY, mockWorkbench } from './workbench-fixture'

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
