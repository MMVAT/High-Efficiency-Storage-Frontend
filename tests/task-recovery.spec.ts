import { test, expect } from '@playwright/test'
import { PATCH_ID, PNG, PROXY, WSI_ID, mockWorkbench, patchTask, wsiTask } from './workbench-fixture'

test.use({ reducedMotion: 'reduce' })
test.afterEach(async ({page}) => { await page.unrouteAll({behavior: 'wait'}) })

const recoveryButton = {name: /^恢复输入/}
const snapshot = `/storage/runs/users/fixture/runs/${WSI_ID}/input_manifest.csv`

test('recovery replaces an unrelated WSI draft with the submitted source and a zero limit', async ({page, baseURL}) => {
  await page.setViewportSize({width: 360, height: 800})
  const failed = {...wsiTask({status: 'failed', stage: 'reconstructing', error: 'Manifest row 2 could not be read', manifest: snapshot}),
    source_manifest: '/research/original.csv', max_downstream_patches: 0}
  const fixture = await mockWorkbench(page, baseURL, [failed])
  await page.goto(`${PROXY}#/wsi`)
  const drawer = page.getByRole('dialog', {name: '输入与任务'})
  await page.getByRole('button', {name: '打开输入和任务列表'}).click()
  const manifest = drawer.getByLabel('服务器清单路径')
  const limit = drawer.getByLabel('下游分析 Patch 上限')
  await manifest.fill('/research/unrelated.csv')
  await limit.fill('12')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', {name: '打开输入和任务列表'})).toBeFocused()
  const restore = page.getByRole('button', recoveryButton)
  await restore.focus()
  await page.keyboard.press('Enter')
  await expect(manifest).toBeFocused()
  await expect(manifest).toHaveValue(failed.source_manifest)
  await expect(limit).toHaveValue('0')
  expect(fixture.requests.filter(r => r.method === 'POST')).toHaveLength(0)
  await page.keyboard.press('Escape')
  await expect(restore).toBeFocused()
  await restore.click()
  await drawer.getByRole('button', {name: '加入 WSI 队列'}).click()
  expect(JSON.parse(fixture.requests.find(r => r.method === 'POST')!.body!)).toEqual({manifest: failed.source_manifest, max_downstream_patches: 0})
  fixture.assertClean()
})

for (const [label, path, expected] of [
  ['external manifest', '/research/manifests/input_manifest.csv', '/research/manifests/input_manifest.csv'],
  ['private snapshot', snapshot, ''],
]) {
  test(`legacy recovery uses the ${label} appropriately`, async ({page, baseURL}) => {
    const failed = wsiTask({status: 'failed', stage: 'manifest', error: 'Source unavailable', manifest: path})
    const fixture = await mockWorkbench(page, baseURL, [failed])
    await page.goto(`${PROXY}#/wsi`)
    const manifest = page.getByLabel('服务器清单路径')
    await manifest.fill('/scratch/other.csv')
    await page.getByLabel('下游分析 Patch 上限').fill('80')
    await page.getByRole('button', recoveryButton).click()
    await expect(manifest).toBeFocused()
    await expect(manifest).toHaveValue(expected)
    await expect(page.getByLabel('下游分析 Patch 上限')).toHaveValue('2048')
    if (!expected) {
      await expect(page.getByRole('button', {name: '加入 WSI 队列'})).toBeDisabled()
      await expect(manifest).toHaveAccessibleDescription(/请输入原始清单路径/)
    }
    expect(fixture.requests.filter(r => r.method === 'POST')).toHaveLength(0)
  })
}

test('Patch recovery reuses only a file submitted for that task and requires re-selection after reload', async ({page, baseURL}) => {
  const historical = patchTask({id: 'dddddddddddddddddddddddd', filename: 'same.png', status: 'failed', stage: 'encoding', error: 'Failed history'})
  const submission = patchTask({id: PATCH_ID, filename: 'same.png', status: 'failed', stage: 'encoding', error: 'Failed current'})
  const fixture = await mockWorkbench(page, baseURL, [historical])
  fixture.setPatchSubmission(submission)
  await page.goto(`${PROXY}#/patch`)
  const choose = page.getByLabel('上传 Patch 图像')
  const run = page.getByRole('button', {name: '运行 HistoCodec'})
  await choose.setInputFiles({name: 'same.png', mimeType: 'image/png', buffer: PNG})
  await run.click()
  await expect(page.locator('.task-error')).toContainText('Failed current')
  // The fixture starts with the historical item first. Its snapshot and the newly submitted task share a filename.
  const selectHistory = page.locator('.task-list-items button[aria-pressed="false"]').filter({hasText:'same.png'})
  await selectHistory.click()
  await expect(page.locator('.task-error')).toContainText('Failed history')
  const restore = page.getByRole('button', recoveryButton)
  await restore.click()
  await expect(run).toBeDisabled()
  const upload = page.getByRole('button', {name: /选择或拖入病理图像/})
  await expect(upload).toBeFocused()
  await expect(upload).toHaveAccessibleDescription(/请重新选择.*same\.png/)
  await expect(page.locator('.file-info')).toHaveCount(0)
  await expect(page.locator('.upload-target img')).toHaveCount(0)
  await page.locator('.task-list-items button[aria-pressed="false"]').filter({hasText:'same.png'}).click()
  await expect(page.locator('.task-error')).toContainText('Failed current')
  await restore.click()
  await expect(page.getByRole('button', {name:/更换输入图像/})).toBeFocused()
  await expect(run).toBeEnabled()
  await expect(page.locator('.file-info')).toContainText('same.png')
  await page.reload()
  await expect(page.locator('.task-error')).toContainText('Failed current')
  await restore.click()
  await expect(upload).toBeFocused()
  await expect(run).toBeDisabled()
  await expect(upload).toHaveAccessibleDescription(/请重新选择.*same\.png/)
  expect(fixture.requests.filter(r => r.method === 'POST')).toHaveLength(1)
  fixture.assertClean()
})

test('live feedback tracks stage and progress changes, ignores elapsed ticks, and announces the error once', async ({page, baseURL}) => {
  const pending = wsiTask({status: 'queued', stage: 'manifest', processed: 0, total: 4, elapsed_seconds: 0})
  const fixture = await mockWorkbench(page, baseURL, [pending])
  await page.goto(`${PROXY}#/wsi`)
  const live = page.getByTestId('task-status-live')
  await expect(live).toContainText('排队中')
  const running = {...pending, status: 'running' as const, stage: 'reconstructing', processed: 1}
  fixture.setTask(running)
  await expect(live).toContainText('逐批重建')
  await expect(live).toContainText('1/4')
  fixture.setTask({...running, processed: 2})
  await expect(live).toContainText('2/4')
  await live.evaluate(node => {
    node.setAttribute('data-changes', '0')
    new MutationObserver(() => node.setAttribute('data-changes', String(Number(node.getAttribute('data-changes'))+1)))
      .observe(node, {childList: true, subtree: true, characterData: true})
  })
  fixture.setTask({...running, processed: 2, elapsed_seconds: 9})
  await expect(page.locator('.pipeline-timing')).toContainText('9s')
  await expect(live).toHaveAttribute('data-changes','0')
  const error = 'Manifest source disappeared'
  fixture.setTask({...running, processed: 2, elapsed_seconds: 10, status: 'failed', error})
  await expect(page.getByRole('alert')).toContainText(error)
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(live).toContainText('处理失败')
  await expect(live).toContainText(error)
  fixture.assertClean()
})
