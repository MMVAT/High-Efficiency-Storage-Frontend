import { test, expect } from '@playwright/test'
import { mockWorkbench, patchTask, PROXY, wsiTask } from './workbench-fixture'

test.use({ reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } })
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

test('desktop panes independently release viewer space and restore it', async ({ page, baseURL }) => {
  await mockWorkbench(page, baseURL, [patchTask()])
  await page.goto(PROXY + '#/patch')
  const width = () => page.locator('.main-viewer').evaluate(node => node.clientWidth)
  const initial = await width()
  await page.getByRole('button', { name: '收起输入栏' }).click()
  await expect(page.locator('.source-panel')).toBeHidden()
  await expect.poll(width).toBeGreaterThan(initial)
  const onePane = await width()
  await page.getByRole('button', { name: '收起洞察栏' }).click()
  await expect(page.locator('.analysis-panel')).toBeHidden()
  await expect.poll(width).toBeGreaterThan(onePane)
  await expect(page.locator('.pipeline')).toBeVisible()
  await page.getByRole('button', { name: '展开输入栏' }).click()
  await expect(page.locator('.source-panel')).toBeVisible()
  await page.getByRole('button', { name: '展开洞察栏' }).click()
  await expect(page.locator('.analysis-panel')).toBeVisible()
  await expect.poll(width).toBe(initial)
})

test('queue filters combine name, ID and status and reset across workspaces', async ({ page, baseURL }) => {
  const statuses = ['queued', 'running', 'completed', 'completed', 'failed'] as const
  await mockWorkbench(page, baseURL, [...statuses.map((status, index) => patchTask({ id: String(index + 1).repeat(24), filename: 'sample-' + index + '.png', status })), wsiTask()])
  await page.goto(PROXY + '#/patch')
  const search = page.getByLabel('筛选任务')
  const rows = page.locator('.task-list-items .task-item')
  const filters = page.locator('.task-filter-bar')
  await filters.getByRole('button', { name: '进行中' }).click()
  await expect(rows).toHaveCount(2)
  await search.fill('SAMPLE-1')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('sample-1.png')
  await search.fill('555555')
  await expect(rows).toHaveCount(0)
  await page.getByRole('button', { name: '重置筛选' }).click()
  await expect(rows).toHaveCount(5)
  await filters.getByRole('button', { name: '失败' }).click()
  await search.fill('555555')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('sample-4.png')
  await page.getByRole('tab', { name: 'WSI 任务' }).click()
  await expect(filters).toHaveCount(0)
  await page.getByRole('tab', { name: 'Patch 实验' }).click()
  await expect(search).toHaveValue('')
  await expect(rows).toHaveCount(5)
})

test('zoom presets and divider reset are independent', async ({ page, baseURL }) => {
  await mockWorkbench(page, baseURL, [patchTask()])
  await page.goto(PROXY + '#/patch')
  const viewer = page.locator('.main-viewer')
  for (const zoom of [2, 4]) {
    const preset = viewer.getByRole('button', { name: zoom + '×', exact: true })
    await preset.click()
    await expect(preset).toHaveAttribute('aria-pressed', 'true')
    await expect(viewer.locator('.av-fit-button')).toContainText(zoom * 100 + '%')
  }
  const slider = viewer.getByRole('slider')
  await slider.press('ArrowRight')
  await expect(slider).toHaveValue('51')
  await viewer.locator('.av-divider > span').dblclick()
  await expect(slider).toHaveValue('50')
  await expect(viewer.locator('.av-fit-button')).toContainText('400%')
})

test('measured compression and quality remain in view across results tabs', async ({ page, baseURL }) => {
  await mockWorkbench(page, baseURL, [patchTask()])
  await page.goto(PROXY + '#/patch')
  await expect(page.getByTitle('压缩倍率')).toHaveText('4.8×')
  for (const name of ['文件', '详情', '分析']) {
    await page.locator('.rp-tabs').getByRole('tab', { name: new RegExp(name) }).click()
    const glance = page.locator('.rp-glance')
    await expect(glance).toBeVisible()
    await expect(glance).toContainText('PSNR 33.25 dB')
    await expect(glance).toContainText('节省 79.0%')
    await expect(glance).toContainText('4.8×')
  }
})

test('English workbench fits the supported viewport widths', async ({ page, baseURL }) => {
  const tasks = Array.from({ length: 5 }, (_, index) => patchTask({ id: String(index + 1).repeat(24) }))
  await mockWorkbench(page, baseURL, tasks)
  await page.goto(PROXY + '#/patch')
  await page.getByRole('button', { name: 'Switch to English', exact: true }).click()
  await expect(page.getByTitle('Compression ratio')).toHaveText('4.8×')
  for (const width of [360, 761, 768, 1000, 1280, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(() => page.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
    await expect(page.locator('.workspace-pane-toggles')).toBeVisible({ visible: width >= 1181 })
    expect(await page.locator('main').innerText()).not.toMatch(/\p{Script=Han}/u)
  }
})
