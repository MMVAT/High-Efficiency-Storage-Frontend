import { test, expect, type Page } from '@playwright/test'
import { mockWorkbench, patchTask, wsiTask, PROXY, PATCH_ID, OTHER_WSI_ID, WSI_ID } from './workbench-fixture'

function deleteButton(page: Page, taskName: string) {
  return page.locator('.task-item-row', { hasText: taskName }).getByRole('button', { name: /^(删除记录|Delete record)$/ })
}

test.use({ reducedMotion: 'reduce' })
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

test('204 deletes the selected Patch record with CSRF protection', async ({ page, baseURL }) => {
  const fixture = await mockWorkbench(page, baseURL, [patchTask(), patchTask({ id: 'second', filename: 'second.png' })])
  const endpoint = PROXY + 'api/tasks/' + PATCH_ID
  await page.route('**' + endpoint, route => route.fulfill({ status: 204 }))
  await page.goto(PROXY + '#/patch')
  await expect(page.locator('.task-item.selected')).toContainText('test-patch.png')
  await deleteButton(page, 'test-patch.png').click()
  const pending = page.waitForRequest(request => new URL(request.url()).pathname === endpoint && request.method() === 'DELETE')
  await page.getByRole('button', { name: '确认删除' }).click()
  expect(await (await pending).allHeaders()).toMatchObject({ 'x-csrf-token': 'fixture-csrf-token', 'x-histocodec-request': '1' })
  await expect(page.locator('.task-list-feedback')).toHaveText('已删除记录。')
  await expect(page.locator('.task-item')).toHaveCount(1)
  await expect(page.locator('.task-item.selected')).toContainText('second.png')
  await expect(page.locator('.task-hidden-bar')).toHaveCount(0)
  fixture.assertClean()
})

test('405 hides a WSI record until explicitly restored, including across reload', async ({ page, baseURL }) => {
  const fixture = await mockWorkbench(page, baseURL, [wsiTask(), wsiTask({ id: OTHER_WSI_ID }), patchTask()])
  await page.route('**' + PROXY + 'api/tasks/' + WSI_ID, route => route.fulfill({ status: 405 }))
  await page.goto(PROXY + '#/wsi')
  await deleteButton(page, 'slide-alpha').click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page.locator('.task-list-feedback')).toHaveText('已从列表隐藏，可随时恢复。')
  await expect(page.locator('.task-item.selected')).toContainText('slide-beta')
  await page.reload()
  await expect(page.locator('.task-hidden-bar')).toContainText('已隐藏 1 条记录')
  await expect(page.locator('.task-item')).toHaveCount(1)
  await expect(page.locator('.task-item.selected')).toContainText('slide-beta')
  await page.getByRole('button', { name: '恢复显示' }).click()
  await expect(page.locator('.task-item').filter({ hasText: 'slide-alpha' })).toBeVisible()
  await expect(page.locator('.task-hidden-bar')).toHaveCount(0)
  fixture.assertClean()
})

for (const width of [360, 1440]) {
  test('English confirmation, active guards and cancellation at ' + width + 'px', async ({ page, baseURL }) => {
    const fixture = await mockWorkbench(page, baseURL, [patchTask(), ...(['queued', 'running'] as const).map(status => patchTask({ id: status, filename: status + '.png', status }))])
    await page.addInitScript(() => localStorage.setItem('histocodec.language', 'en'))
    await page.setViewportSize({ width, height: 900 })
    await page.goto(PROXY + '#/patch')
    if (width === 360) await page.getByRole('button', { name: 'Open inputs and task list' }).click()
    for (const status of ['queued', 'running']) await expect(deleteButton(page, status + '.png')).toBeDisabled()
    const trigger = deleteButton(page, 'test-patch.png')
    await trigger.click()
    await expect(page.locator('.task-delete-confirm')).toContainText('Delete record?')
    expect(await page.locator('main').innerText()).not.toMatch(/\p{Script=Han}/u)
    expect(await page.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - innerWidth)).toBe(0)
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.locator('.task-delete-confirm')).toHaveCount(0)
    await trigger.click()
    await trigger.press('Escape')
    await expect(page.locator('.task-delete-confirm')).toHaveCount(0)
    expect(fixture.requests.filter(request => request.method === 'DELETE')).toEqual([])
    fixture.assertClean()
  })
}

test('server failure leaves the record selected and reports the error', async ({ page, baseURL }) => {
  await mockWorkbench(page, baseURL, [patchTask()])
  await page.route('**' + PROXY + 'api/tasks/' + PATCH_ID, route => route.fulfill({ status: 500, json: { error: 'Deletion unavailable' } }))
  await page.goto(PROXY + '#/patch')
  await deleteButton(page, 'test-patch.png').click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page.locator('.task-list [role="alert"]')).toContainText('Deletion unavailable')
  await expect(page.locator('.task-item.selected')).toContainText('test-patch.png')
  await expect(page.locator('.task-hidden-bar')).toHaveCount(0)
})
