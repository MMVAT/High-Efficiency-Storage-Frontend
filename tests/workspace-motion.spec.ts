import { test, expect, type Locator, type Page } from '@playwright/test'
import { PROXY, WSI_ID, mockWorkbench, patchTask, wsiTask } from './workbench-fixture'

test.afterEach(async ({ page }) => {
  // Keep every API intercepted until outstanding proxy asset callbacks finish.
  await page.unrouteAll({ behavior: 'wait' })
})

async function runningLoops(locator: Locator) {
  return locator.evaluate(node => node.getAnimations({ subtree: true })
    .filter(animation => animation.effect?.getTiming().iterations === Infinity && animation.playState === 'running')
    .map(animation => Number(animation.currentTime || 0)))
}

async function homePlayback(page: Page, state: 'playing' | 'paused', kind: 'patch' | 'wsi') {
  const navigation = page.getByRole('navigation', { name: '主导航' })
  await navigation.getByRole('link', { name: '首页', exact: true }).click()
  const home = page.locator('.home-page')
  await expect(home).toBeVisible()
  if (await home.getAttribute('data-motion') !== state) await page.locator('.home-motion-control').click()
  await expect(home).toHaveAttribute('data-motion', state)
  await navigation.getByRole('link', { name: '工作台', exact: true }).click()
  if (kind === 'wsi') await page.getByRole('tab', { name: 'WSI 任务', exact: true }).click()
  await expect(page.locator('.workspace-mode')).toHaveAttribute('data-workspace-motion', state)
  await expect(page.locator('.workspace-motion-control, .home-motion-control')).toHaveCount(0)
}

test('home is the only playback control and its reduced-motion override persists in the workspace', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await mockWorkbench(page, baseURL, [patchTask({
    status: 'running', stage: 'encoding', elapsed_seconds: 4, progress: .3,
    artifacts: {}, metrics: undefined, feature: undefined,
  })])
  await page.goto(`${PROXY}#/patch`)
  const workspace = page.locator('.workspace-mode')
  const pipeline = page.locator('.pipeline')
  await expect(pipeline).toHaveAttribute('data-task-state', 'running')
  await expect(workspace).toHaveAttribute('data-workspace-motion', 'paused')
  await expect(page.locator('.workspace-motion-control, .home-motion-control')).toHaveCount(0)
  expect(await runningLoops(pipeline)).toEqual([])

  await homePlayback(page, 'playing', 'patch')
  await expect.poll(async () => (await runningLoops(pipeline)).length).toBeGreaterThan(0)
  const firstTime = (await runningLoops(pipeline))[0]
  await expect.poll(async () => (await runningLoops(pipeline))[0], { message: 'a running CSS animation must actually advance after the home override' }).toBeGreaterThan(firstTime + 40)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('histocodec.home-motion'))).toBe('play')
  await page.reload()
  await expect(workspace).toHaveAttribute('data-workspace-motion', 'playing')
  await expect.poll(async () => (await runningLoops(pipeline)).length).toBeGreaterThan(0)

  await homePlayback(page, 'paused', 'patch')
  await page.reload()
  await expect(pipeline).toHaveAttribute('data-task-state', 'running')
  await expect(workspace).toHaveAttribute('data-workspace-motion', 'paused')
  expect(await runningLoops(pipeline)).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('histocodec.home-motion'))).toBe('pause')
  fixture.assertClean()
})

test('pipeline motion follows actual status while pausing leaves task polling and measured progress active', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const queued = wsiTask({
    status: 'queued', stage: 'manifest', elapsed_seconds: 0,
    processed: 0, total: 12, progress: 0, artifacts: {}, metrics: undefined, downstream: undefined, results: null,
  })
  const fixture = await mockWorkbench(page, baseURL, [queued])
  await page.goto(`${PROXY}#/wsi`)
  const workspace = page.locator('.workspace-mode')
  const pipeline = page.locator('.pipeline')
  const progress = page.getByRole('progressbar', { name: '已重建 Patch' })
  await expect(workspace).toHaveAttribute('data-workspace-motion', 'playing')
  await expect(pipeline).toHaveAttribute('data-task-state', 'queued')
  expect(await runningLoops(pipeline), 'queued input is not an executing stage').toEqual([])

  const running = { ...queued, status: 'running' as const, stage: 'reconstructing', processed: 3, elapsed_seconds: 8, progress: .25 }
  fixture.setTask(running)
  await expect(progress).toHaveAttribute('aria-valuenow', '3')
  await expect(progress).toHaveAttribute('aria-valuemax', '12')
  await expect(page.locator('.patch-progress')).toContainText('25.0%')
  await expect(pipeline.locator('[aria-current="step"]')).toContainText('逐批重建')
  await expect.poll(async () => (await runningLoops(pipeline)).length).toBeGreaterThan(0)
  await page.waitForTimeout(200)
  await expect(progress).toHaveAttribute('aria-valuenow', '3')
  expect(await progress.locator('span').evaluate(node => (node as HTMLElement).style.width)).toBe('25%')

  await homePlayback(page, 'paused', 'wsi')
  await expect(workspace).toHaveAttribute('data-workspace-motion', 'paused')
  await expect.poll(() => runningLoops(pipeline)).toEqual([])
  const previousPolls = fixture.pollCounts.get(WSI_ID) || 0
  fixture.setTask({ ...running, processed: 7, elapsed_seconds: 16, progress: 7 / 12 })
  await expect(progress).toHaveAttribute('aria-valuenow', '7')
  await expect(page.locator('.patch-progress')).toContainText('58.3%')
  await expect.poll(() => fixture.pollCounts.get(WSI_ID) || 0).toBeGreaterThan(previousPolls)
  expect(await progress.locator('span').evaluate(node => parseFloat((node as HTMLElement).style.width))).toBeCloseTo(7 / 12 * 100, 3)
  expect(await runningLoops(pipeline)).toEqual([])

  await homePlayback(page, 'playing', 'wsi')
  await expect.poll(async () => (await runningLoops(pipeline)).length).toBeGreaterThan(0)
  fixture.setTask({ ...running, status: 'completed', stage: 'completed', processed: 12, elapsed_seconds: 25, progress: 1 })
  await expect(pipeline).toHaveAttribute('data-task-state', 'completed')
  await expect(progress).toHaveAttribute('aria-valuenow', '12')
  await expect(page.locator('.patch-progress')).toContainText('100.0%')
  await expect(pipeline.locator('.pipeline-step.done')).toHaveCount(5)
  await expect(pipeline.locator('[aria-current="step"]')).toHaveCount(0)
  await expect.poll(() => runningLoops(pipeline)).toEqual([])
  fixture.assertClean()
})

test('360px workbench retains accessible tabs and its input drawer without a local playback control', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  await homePlayback(page, 'playing', 'wsi')
  const trigger = page.getByRole('button', { name: '打开输入和任务列表', exact: true })
  for (const button of [page.getByRole('tab', { name: 'Patch 实验', exact: true }), page.getByRole('tab', { name: 'WSI 任务', exact: true }), trigger]) {
    await expect(button).toBeVisible()
    await expect(button).toBeEnabled()
    const box = await button.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(360)
  }
  await trigger.click()
  const drawer = page.getByRole('dialog', { name: '输入与任务' })
  await expect(drawer).toBeVisible()
  const manifest = '/research/manifests/unsent-motion-check.csv'
  await drawer.getByLabel('服务器清单路径').fill(manifest)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(drawer.getByLabel('服务器清单路径')).toHaveValue(manifest)
  await drawer.getByRole('button', { name: '关闭输入面板', exact: true }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath('workspace-mobile-controls.png') })
  expect(fixture.requests.filter(request => request.method === 'POST')).toEqual([])
  fixture.assertClean()
})
