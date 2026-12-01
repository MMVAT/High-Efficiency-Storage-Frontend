import { test, expect, type Locator, type Page } from '@playwright/test'
import type { Task } from '../src/lib/api'
import { PROXY, PATCH_ID, WSI_ID, patchTask, wsiTask, mockWorkbench } from './workbench-fixture'

test.use({ reducedMotion: 'reduce' })

// Geometric image fixtures exercise aspect ratio and navigation, never image quality.
async function mockArtifacts(page: Page, baseURL: string | undefined, tasks: Task[]) {
  const fixture = await mockWorkbench(page, baseURL, tasks)
  await page.route('**/result/**', async route => {
    const url = new URL(route.request().url())
    if (!/\.(png|jpe?g)$/.test(url.pathname)) return route.fallback()
    // The saved latent preview is a tall 28 × 512 numerical strip. Also keep
    // a wide feature fixture so neither shape can be stretched into a square.
    const latent = url.pathname.includes('latent_preview')
    const feature = url.pathname.includes('feature_preview')
    const width = latent ? 28 : feature ? 768 : 512
    const height = feature ? 192 : 512
    const fill = url.pathname.includes('reconstruction') ? '#b9b5d8' : '#e2b8cf'
    return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${fill}"/><path d="M0 0L${width} ${height}M${width} 0L0 ${height}" stroke="#785c85" stroke-width="6"/></svg>` })
  })
  return fixture
}

async function openArtifact(page: Page, name: string) {
  await page.getByRole('button', { name: `放大 ${name}`, exact: true }).click()
  const dialog = page.locator('.av-artifact-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.av-frame img')).not.toHaveCount(0)
  return dialog
}

async function expectImage(dialog: Locator, label: string, id: string, filename: string) {
  const img = dialog.getByRole('img', { name: label, exact: true })
  await expect(img).toHaveAttribute('src', new RegExp(`${PROXY}result/${id}/${filename.replaceAll('.', '\\.')}($|\\?)`))
  await expect.poll(() => img.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true)
}

async function expectViewportFit(dialog: Locator, page: Page, minimumImageSize: number, maximumStageRatio: number) {
  await expect.poll(async () => {
    const frame = await dialog.locator('.av-frame').boundingBox()
    return frame ? Math.min(frame.width, frame.height) : 0
  }).toBeGreaterThanOrEqual(minimumImageSize)
  const geometry = await dialog.evaluate(node => {
    const bounds = node.getBoundingClientRect()
    const stage = node.querySelector('.av-stage')!.getBoundingClientRect()
    const frame = node.querySelector('.av-frame')!.getBoundingClientRect()
    return { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight, stageWidth: stage.width, stageHeight: stage.height, frameWidth: frame.width, frameHeight: frame.height }
  })
  expect(geometry.left).toBeGreaterThanOrEqual(0)
  expect(geometry.top).toBeGreaterThanOrEqual(0)
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1)
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportHeight + 1)
  expect(Math.abs(geometry.frameWidth - geometry.frameHeight)).toBeLessThan(1)
  expect(geometry.frameWidth / Math.min(geometry.stageWidth, geometry.stageHeight)).toBeGreaterThanOrEqual(0.9)
  expect(geometry.stageWidth / geometry.stageHeight).toBeLessThanOrEqual(maximumStageRatio)
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
  for (const label of ['原始图像', '重建图像', '对比', '放大图像', '重置为适应画布']) {
    const button = dialog.getByRole('button', { name: label, exact: true })
    await expect(button).toBeVisible()
    await expect(button).toBeInViewport()
    // Trial clicks detect glass overlays, clipped controls and inaccessible focus layers.
    await button.click({ trial: true })
  }
}

for (const kind of ['patch', 'wsi'] as const) {
  test(`${kind} artifact modal opens the selected real image and switches original/reconstruction/comparison`, async ({ page, baseURL }) => {
    const fixture = await mockArtifacts(page, baseURL, [kind === 'patch' ? patchTask() : wsiTask()])
    const id = kind === 'patch' ? PATCH_ID : WSI_ID
    await page.goto(`${PROXY}#/${kind}`)
    let dialog = await openArtifact(page, kind === 'patch' ? '原始图像' : '原始 Patch')
    await expect(dialog.getByRole('button', { name: '原始图像', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expectImage(dialog, '原始图像预览', id, 'original.png')
    await expect(dialog.getByRole('img', { name: '重建图像预览', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: '重建图像', exact: true }).click()
    await expectImage(dialog, '重建图像预览', id, 'reconstruction.png')
    await expect(dialog.getByRole('img', { name: '原始图像预览', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: '对比', exact: true }).click()
    await expectImage(dialog, '原始图像预览', id, 'original.png')
    await expectImage(dialog, '重建图像预览', id, 'reconstruction.png')
    await dialog.getByRole('slider', { name: '原始图像显示比例' }).fill('72')
    await expect(dialog.getByRole('slider', { name: '原始图像显示比例' })).toHaveValue('72')
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    dialog = await openArtifact(page, '重建图像')
    await expect(dialog.getByRole('button', { name: '重建图像', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expectImage(dialog, '重建图像预览', id, 'reconstruction.png')
    await expect(dialog.getByRole('img', { name: '原始图像预览', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: '原始图像', exact: true }).click()
    await expectImage(dialog, '原始图像预览', id, 'original.png')
    fixture.assertClean()
  })
}

test('Base artifacts stay correctly labelled while offering the actual tissue comparison', async ({ page, baseURL }) => {
  const fixture = await mockArtifacts(page, baseURL, [patchTask(), wsiTask()])
  for (const [kind, name, id, filename] of [
    ['patch', '已存储 Base', PATCH_ID, 'base.png'],
    ['patch', '放大 Base', PATCH_ID, 'base_upsampled.png'],
    ['wsi', '放大 Base', WSI_ID, 'base_upsampled.png'],
  ]) {
    await page.goto(`${PROXY}#/${kind}`)
    const dialog = await openArtifact(page, name)
    await expect(dialog.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expectImage(dialog, `${name}预览`, id, filename)
    await expect(dialog.getByRole('link', { name: `下载 ${name}`, exact: true })).toHaveAttribute('href', new RegExp(`/${filename.replaceAll('.', '\\.')}($|\\?)`))
    await expect(dialog.getByRole('img', { name: '原始图像预览', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: '对比', exact: true }).click()
    await expectImage(dialog, '原始图像预览', id, 'original.png')
    await expectImage(dialog, '重建图像预览', id, 'reconstruction.png')
    await dialog.getByRole('button', { name, exact: true }).click()
    await expectImage(dialog, `${name}预览`, id, filename)
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  }
  fixture.assertClean()
})

test('latent and semantic feature previews are independent numerical visualizations', async ({ page, baseURL }) => {
  const fixture = await mockArtifacts(page, baseURL, [patchTask()])
  await page.goto(`${PROXY}#/patch`)
  for (const [name, filename, aspect] of [['量化 Latent', 'latent_preview.png', 28 / 512], ['语义特征', 'feature_preview.png', 4]] as const) {
    const dialog = await openArtifact(page, name)
    await expect(dialog).toContainText('不对应组织空间位置')
    await expectImage(dialog, `${name}预览`, PATCH_ID, filename)
    await expect(dialog.getByRole('group', { name: '图像显示模式' })).toHaveCount(0)
    await expect(dialog.getByRole('slider', { name: '原始图像显示比例' })).toHaveCount(0)
    const frame = await dialog.locator('.av-frame').boundingBox()
    expect(frame!.width / frame!.height).toBeCloseTo(aspect, 3)
    await dialog.getByRole('button', { name: '放大图像', exact: true }).click()
    await expect(dialog.getByRole('button', { name: '重置为适应画布' })).toContainText('125%')
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  }
  fixture.assertClean()
})

test('missing original or reconstruction never enables a fictitious comparison', async ({ page, baseURL }) => {
  const root = `/result/${PATCH_ID}`
  const fixture = await mockArtifacts(page, baseURL, [patchTask({ artifacts: { original_url: `${root}/original.png`, base_url: `${root}/base.png` } })])
  await page.goto(`${PROXY}#/patch`)
  let dialog = await openArtifact(page, '原始图像')
  await expectImage(dialog, '原始图像预览', PATCH_ID, 'original.png')
  await expect(dialog.getByRole('button', { name: '重建图像', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '对比', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('img', { name: '重建图像预览', exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.getByRole('button', { name: '放大 重建图像', exact: true })).toBeDisabled()
  fixture.setTask(patchTask({ artifacts: { reconstruction_url: `${root}/reconstruction.png`, base_url: `${root}/base.png` } }))
  await expect(page.getByRole('button', { name: '放大 原始图像', exact: true })).toBeDisabled()
  dialog = await openArtifact(page, '重建图像')
  await expectImage(dialog, '重建图像预览', PATCH_ID, 'reconstruction.png')
  await expect(dialog.getByRole('button', { name: '原始图像', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '对比', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('img', { name: '原始图像预览', exact: true })).toHaveCount(0)
  fixture.assertClean()
})

for (const viewport of [{ width: 1440, height: 1100, minimum: 600, maximumStageRatio: 1.5 }, { width: 360, height: 800, minimum: 250, maximumStageRatio: 1.5 }, { width: 800, height: 500, minimum: 280, maximumStageRatio: 2 }]) {
  test(`${viewport.width}px dialog devotes space to the square image and keeps controls clickable`, async ({ page, baseURL }) => {
    await page.setViewportSize(viewport)
    const fixture = await mockArtifacts(page, baseURL, [patchTask()])
    await page.goto(`${PROXY}#/patch`)
    let dialog = await openArtifact(page, '原始图像')
    await expectImage(dialog, '原始图像预览', PATCH_ID, 'original.png')
    await expectViewportFit(dialog, page, viewport.minimum, viewport.maximumStageRatio)
    await dialog.getByRole('button', { name: '放大图像', exact: true }).click()
    await expect(dialog.getByRole('button', { name: '重置为适应画布' })).toContainText('125%')
    await dialog.getByRole('button', { name: '重置为适应画布' }).click()
    await expect(dialog.getByRole('button', { name: '重置为适应画布' })).toContainText('100%')
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    dialog = await openArtifact(page, '重建图像')
    await expect(dialog.getByRole('button', { name: '重置为适应画布' })).toContainText('100%')
    await expectImage(dialog, '重建图像预览', PATCH_ID, 'reconstruction.png')
    await dialog.getByRole('button', { name: '对比', exact: true }).click()
    await expect(dialog.getByRole('slider', { name: '原始图像显示比例' })).toBeInViewport()
    fixture.assertClean()
  })
}

test('modal fullscreen remains clickable in notebook iframes and Escape restores the same dialog', async ({ page, baseURL }) => {
  await page.addInitScript(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('Fullscreen unavailable in notebook iframe')) })
  const fixture = await mockArtifacts(page, baseURL, [patchTask()])
  await page.goto(`${PROXY}#/patch`)
  const dialog = await openArtifact(page, '原始图像')
  await expectImage(dialog, '原始图像预览', PATCH_ID, 'original.png')
  const normal = await dialog.boundingBox()
  await dialog.getByRole('button', { name: '全屏查看', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '退出全屏查看', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  const expanded = await dialog.boundingBox()
  expect(expanded!.width).toBeGreaterThan(normal!.width)
  expect(expanded!.height).toBeGreaterThan(normal!.height)
  await dialog.getByRole('button', { name: '重建图像', exact: true }).click()
  await expectImage(dialog, '重建图像预览', PATCH_ID, 'reconstruction.png')
  await dialog.getByRole('button', { name: '对比', exact: true }).click()
  await dialog.getByRole('slider', { name: '原始图像显示比例' }).fill('63')
  await dialog.getByRole('button', { name: '放大图像', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '重置为适应画布' })).toContainText('125%')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: '全屏查看', exact: true })).toBeVisible()
  await expect(dialog.getByRole('slider', { name: '原始图像显示比例' })).toHaveValue('63')
  await expect(dialog.getByRole('button', { name: '重置为适应画布' })).toContainText('125%')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  fixture.assertClean()
})
