import { expect, test, type Page } from '@playwright/test'
import { mockWorkbench, PROXY } from './workbench-fixture'

test.use({ reducedMotion: 'reduce' })
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

async function fits(page: Page) {
  await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
}

for (const english of [false, true]) {
  test(`public capability visuals fit in ${english ? 'English' : 'Chinese'}`, async ({ page, baseURL }) => {
    await mockWorkbench(page, baseURL)
    await page.goto(PROXY + '#/')
    if (english) await page.getByRole('button', { name: 'Switch to English', exact: true }).click()
    const strip = page.getByRole('region', { name: english ? 'Core capabilities' : '核心技术特性' })
    await expect(strip.locator('strong')).toHaveText(['1024² → 128² + Latent', '768-D CONCH CLS', 'WSI DeepZoom', 'Private Key'])
    await expect(strip.locator('span')).toHaveText(english
      ? ['Dual-stream compression', 'Pre-quantization semantics', 'Progressive slide viewing', 'Per-account key protection']
      : ['双层轻量化压缩', '量化前语义表征', '渐进式全切片阅片', '独立账户密钥保护'])
    for (const route of ['', 'method', 'spatial']) {
      await page.goto(PROXY + '#/' + route)
      const surface = page.locator(route === 'spatial' ? '.spatial-channel-legend' : route === 'method' ? '.method-flow' : '.home-capabilities')
      await expect(surface).toBeVisible()
      for (const width of [360, 761, 768, 1000, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        await fits(page)
        if (!route) await expect.poll(() => strip.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(width <= 1000 ? 2 : 4)
      }
      if (english) await expect(page.locator('main')).not.toContainText(/\p{Script=Han}/u)
    }
    await expect(page.locator('.spatial-channel-legend span')).toHaveText(['H&E', 'Marker A', 'Marker B', 'Coords'])
    await expect(page.locator('.spatial-page')).toHaveAttribute('data-module-status', 'reserved')
    await expect(page.locator('.spatial-page')).toHaveAttribute('data-inference-ready', 'false')
    await expect(page.getByTestId('spatial-capability-message')).toBeVisible()
    await expect(page.locator('.spatial-page input[type=file], .spatial-page button:disabled')).toHaveCount(0)
  })
}

test('method stages pin their routes and clear back to the complete diagram', async ({ page, baseURL }) => {
  await mockWorkbench(page, baseURL)
  await page.goto(PROXY + '#/method')
  const flow = page.locator('.method-flow')
  const inspector = page.locator('.method-flow-inspector')
  const initial = '选择节点，查看输入与输出。'
  await expect(inspector).toHaveText(initial)
  for (const [index, name, output] of [[0, '病理 Patch', '共享编码器'], [1, 'CONCH ViT-B/16', 'CLS 向量'], [2, '图像重建', '重建图块'], [3, '语义表征', '768 维特征']] as const) {
    const node = flow.getByRole('button', { name, exact: true })
    if (index === 1) await node.press('Space')
    else if (index === 2) await node.press('Enter')
    else await node.click()
    await expect(node).toHaveAttribute('aria-pressed', 'true')
    await expect(flow.locator('.is-highlighted > .flow-node-select')).toHaveCount(1)
    await expect(flow.locator('g.is-highlighted')).toHaveCount(index === 1 ? 3 : 1)
    await expect(inspector).toContainText(output)
  }
  await inspector.getByRole('button', { name: '清除选择' }).click()
  await expect(inspector).toHaveText(initial)
  await expect(flow.locator('.is-highlighted, .is-dimmed')).toHaveCount(0)
})
