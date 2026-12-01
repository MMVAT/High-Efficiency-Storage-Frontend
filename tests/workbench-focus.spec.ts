import { test, expect } from '@playwright/test'
import { PROXY, mockWorkbench, patchTask, wsiTask } from './workbench-fixture'

test.use({ reducedMotion: 'reduce' })

test.afterEach(async ({ page }) => {
  // The proxy fixture fetches real static assets. Let active callbacks finish
  // before Playwright closes their page; do not suppress routing errors.
  await page.unrouteAll({ behavior: 'wait' })
})

test('closing Patch and WSI artifact dialogs returns keyboard focus to their thumbnail', async ({ page, baseURL }) => {
  const fixture = await mockWorkbench(page, baseURL, [patchTask(), wsiTask()])
  for (const [kind, title] of [['patch', '原始图像'], ['wsi', '原始 Patch']]) {
    await page.goto(`${PROXY}#/${kind}`)
    const trigger = page.getByRole('button', { name: `放大 ${title}`, exact: true })
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.av-artifact-dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.av-artifact-dialog')).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await page.keyboard.press('Enter')
    await page.locator('.av-artifact-dialog').getByRole('button', { name: '关闭', exact: true }).click()
    await expect(trigger).toBeFocused()
  }
  fixture.assertClean()
})

test('mobile input drawer traps Tab, restores focus, and preserves the form across closing and resizing', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const fixture = await mockWorkbench(page, baseURL, [wsiTask()])
  await page.goto(`${PROXY}#/wsi`)
  const trigger = page.getByRole('button', { name: '打开输入和任务列表', exact: true })
  await trigger.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: '输入与任务' })
  await expect(dialog).toBeVisible()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const close = dialog.getByRole('button', { name: '关闭输入面板', exact: true })
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('link', { name: '了解编码与表征方法' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  const manifest = '/research/manifests/unsent-slide.csv'
  await dialog.getByLabel('服务器清单路径').fill(manifest)
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('')

  await trigger.click()
  await expect(dialog.getByLabel('服务器清单路径')).toHaveValue(manifest)
  // Clicking outside is a real dismissal path, including near the site header.
  await page.locator('.mobile-input-scrim').click({ position: { x: 370, y: 20 } })
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await page.setViewportSize({ width: 1440, height: 1100 })
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.mobile-input-scrim')).toHaveCount(0)
  await expect(page.getByLabel('服务器清单路径')).toHaveValue(manifest)
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('')

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('link', { name: '了解编码与表征方法' }).click()
  await expect(page).toHaveURL(new RegExp(`${PROXY}#/method$`))
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.mobile-input-scrim')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('')
  await expect(page.getByRole('heading', { name: /让病理图像更轻/ })).toBeVisible()
  await expect.poll(() => page.locator('.method-specimen img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
  fixture.assertClean()
})
