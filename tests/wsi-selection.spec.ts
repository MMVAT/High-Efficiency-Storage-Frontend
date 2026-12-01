import { test, expect, type Page } from '@playwright/test'
import type { Task } from '../src/lib/api'

const PROXY = '/proxy/8765/'
const WSI_ID = 'dddddddddddddddddddddddd'
const OTHER_WSI_ID = 'eeeeeeeeeeeeeeeeeeeeeeee'
const CANVAS = { width: 8192, height: 4096 }
const PATCH_SIZE = 1024
// Geometric fixtures exercise non-square WSI layout, not biological image quality.
const SLIDE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#ead2e4"/><path d="M0 200H800M400 0V400" stroke="#896187"/></svg>'
const PATCH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#c6a3c0"/></svg>'

function wsiTask(overrides: Partial<Task> = {}): Task {
  const id = overrides.id || WSI_ID
  const root = `/result/${id}`
  return {
    id, kind: 'wsi', slide_id: id === WSI_ID ? 'selection-alpha' : 'selection-beta',
    manifest: `/research/manifests/${id}.csv`, status: 'completed', stage: 'completed',
    processed: 32, total: 32, progress: 1, elapsed_seconds: 80, preview_version: 4,
    created_at: id === WSI_ID ? '2026-09-26T08:00:00Z' : '2026-09-26T07:00:00Z',
    url_root: root, canvas: CANVAS,
    sample: { index: 2, x: 1024, y: 0, selection: 'representative', selection_scope: 'processed_patches', valid_width: 1024, valid_height: 1024, tissue_ratio: 0.95, tissue_ratio_source: 'clam_tissue_ratio' },
    artifacts: { original_preview_url: `${root}/wsi_original_preview.jpg`, preview_url: `${root}/wsi_preview.jpg`, original_url: `${root}/original.png`, base_url: `${root}/base_upsampled.png`, reconstruction_url: `${root}/reconstruction.png` },
    results: { wsi_url: `${root}/slide.reconstruction.tif` },
    ...overrides,
  }
}

type RegionRequest = { id: string; x: number; y: number }
type RegionResponse = ReturnType<typeof regionResponse>
function regionResponse({ id, x, y }: RegionRequest, reconstructionAvailable = true) {
  const tileX = Math.floor(x / PATCH_SIZE) * PATCH_SIZE
  const tileY = Math.floor(y / PATCH_SIZE) * PATCH_SIZE
  const root = `/api/wsi/${id}/region`
  const query = `?x=${tileX}&y=${tileY}`
  return {
    task_id: id,
    sample: { index: tileY / PATCH_SIZE * 8 + tileX / PATCH_SIZE + 1, x: tileX, y: tileY, selection: 'manual', valid_width: PATCH_SIZE, valid_height: PATCH_SIZE, tissue_ratio: 0.87, tissue_ratio_source: 'clam_tissue_ratio' },
    canvas: CANVAS,
    artifacts: { original_url: `${root}/original.png${query}`, base_url: `${root}/base.png${query}`, ...(reconstructionAvailable ? { reconstruction_url: `${root}/reconstruction.png${query}` } : {}) },
    reconstruction_available: reconstructionAvailable,
    ...(!reconstructionAvailable ? { message: '该区域尚未完成重建，完成后将自动更新。' } : {}),
  }
}

/** Every API is intercepted, including malformed URLs, so tests never submit GPU work. */
async function mockWsi(page: Page, baseURL: string | undefined, initialTasks = [wsiTask()]) {
  const upstream = new URL(baseURL || 'http://127.0.0.1:4173/')
  const tasks = new Map(initialTasks.map(task => [task.id, task]))
  const regionRequests: RegionRequest[] = []
  const paths: string[] = []
  const violations: string[] = []
  const errors: string[] = []
  let handler: ((point: RegionRequest) => RegionResponse | Promise<RegionResponse>) | undefined
  let regionFailure: string | undefined
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!['http:', 'https:'].includes(url.protocol)) return route.continue()
    if (url.origin !== upstream.origin) { violations.push(`external request: ${url.href}`); return route.abort() }
    if (!url.pathname.startsWith(PROXY)) violations.push(`${request.method()} ${url.pathname}`)
    const relative = url.pathname.startsWith(PROXY) ? url.pathname.slice(PROXY.length) : url.pathname.replace(/^\/+/, '')
    paths.push(url.pathname + url.search)
    const json = (value: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (relative === 'api/auth/session') return json({user:{id:'test-researcher',username:'researcher',display_name:'研究账户',role:'user',active:true,must_change_password:false,key_id:'test-key-id',created_at:'2026-09-28T00:00:00Z',allowed_roots:[]},csrf_token:'fixture-csrf-token'})
    if (relative === 'health') return json({ ok: true, model_loaded: true })
    if (relative === 'api/tasks') return json({ tasks: [...tasks.values()] })
    // Match region images and data before generic /api/wsi/{id} task polling.
    const artifact = relative.match(/^api\/wsi\/([^/]+)\/region\/(original|base|reconstruction)\.png$/)
    if (artifact) return route.fulfill({ contentType: 'image/svg+xml', body: PATCH_SVG })
    const region = relative.match(/^api\/wsi\/([^/]+)\/region$/)
    if (region) {
      const point = { id: region[1], x: Number(url.searchParams.get('x')), y: Number(url.searchParams.get('y')) }
      regionRequests.push(point)
      if (regionFailure) return json({ error: regionFailure }, 500)
      return json(handler ? await handler(point) : regionResponse(point, tasks.get(point.id)?.status === 'completed'))
    }
    if (relative.startsWith('api/')) {
      const id = relative.split('/').pop() || ''
      return tasks.has(id) ? json(tasks.get(id)) : json({ error: 'Unknown test API' }, 404)
    }
    if (relative.startsWith('result/')) {
      return route.fulfill({ contentType: 'image/svg+xml', body: relative.includes('wsi_') ? SLIDE_SVG : PATCH_SVG })
    }
    const response = await route.fetch({ url: new URL(relative + url.search, upstream).href })
    return route.fulfill({ response })
  })
  return {
    regionRequests, paths,
    setTask: (task: Task) => tasks.set(task.id, task),
    setRegionHandler: (next: typeof handler) => { handler = next },
    setRegionFailure: (message?: string) => { regionFailure = message },
    assertClean: () => { expect(errors, 'browser exceptions').toEqual([]); expect(violations, 'all requests retain notebook proxy prefix').toEqual([]) },
  }
}

async function readySlide(page: Page) {
  const image = page.locator('.main-viewer').getByRole('img', { name: '原始图像预览', exact: true })
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth === 800 && node.naturalHeight === 400)).toBe(true)
  await page.locator('.main-viewer .av-stage').scrollIntoViewIfNeeded()
}

async function clickSlide(page: Page, x: number, y: number) {
  await page.locator('.main-viewer .av-stage').scrollIntoViewIfNeeded()
  const frame = await page.locator('.main-viewer .av-frame').boundingBox()
  const stage = await page.locator('.main-viewer .av-stage').boundingBox()
  expect(frame).not.toBeNull()
  expect(stage).not.toBeNull()
  const point = { x: frame!.x + frame!.width * x, y: frame!.y + frame!.height * y }
  expect(point.x).toBeGreaterThan(stage!.x)
  expect(point.x).toBeLessThan(stage!.x + stage!.width)
  expect(point.y).toBeGreaterThan(stage!.y)
  expect(point.y).toBeLessThan(stage!.y + stage!.height)
  await page.mouse.click(point.x, point.y)
}

async function expectSelectedPatch(page: Page, x: number, y: number, id = WSI_ID, reconstructionAvailable = true) {
  const strip = page.locator('.artifact-section')
  await expect(strip.getByRole('heading')).toHaveText('选中区域的 Patch')
  await expect(strip.locator('.artifact-context')).toContainText(`x=${x}, y=${y}`)
  for (const [alt, kind] of [['原始 Patch', 'original'], ['放大 Base', 'base'], ...(reconstructionAvailable ? [['重建图像', 'reconstruction']] : [])]) {
    const img = strip.getByRole('img', { name: alt, exact: true })
    await expect(img).toHaveAttribute('src', new RegExp(`${PROXY}api/wsi/${id}/region/${kind}\\.png\\?x=${x}&y=${y}(?:&|$)`))
    await expect.poll(() => img.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true)
  }
  if (!reconstructionAvailable) {
    await expect(strip.getByRole('img', { name: '重建图像', exact: true })).toHaveCount(0)
    await expect(strip.getByRole('button', { name: '放大 重建图像', exact: true })).toBeDisabled()
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(release => { resolve = release })
  return { promise, resolve }
}

test('clicking Whole-slide maps to canvas coordinates and shows all three images of the snapped Patch', async ({ page, baseURL }) => {
  const fixture = await mockWsi(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  await clickSlide(page, 0.2, 0.3)
  await expectSelectedPatch(page, 1024, 1024)
  expect(fixture.regionRequests).toHaveLength(1)
  expect(Math.abs(fixture.regionRequests[0].x - CANVAS.width * 0.2)).toBeLessThan(3)
  expect(Math.abs(fixture.regionRequests[0].y - CANVAS.height * 0.3)).toBeLessThan(3)
  const selection = page.locator('.main-viewer .av-selection')
  await expect(selection).toBeVisible()
  // Computed CSS resolves percentages to pixels; inline values retain canvas ratios.
  expect(await selection.evaluate(node => (node as HTMLElement).style.left)).toBe('12.5%')
  expect(await selection.evaluate(node => (node as HTMLElement).style.top)).toBe('25%')
  expect(await selection.evaluate(node => (node as HTMLElement).style.width)).toBe('12.5%')
  expect(await selection.evaluate(node => (node as HTMLElement).style.height)).toBe('25%')
  await page.getByRole('button', { name: '放大 原始 Patch', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('img', { name: '原始图像预览', exact: true })).toHaveAttribute('src', /region\/original\.png\?x=1024&y=1024/)
  fixture.assertClean()
})

test('letterbox, comparison divider and drag gestures do not select; a click after pan and zoom uses image coordinates', async ({ page, baseURL }) => {
  const fixture = await mockWsi(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  const viewer = page.locator('.main-viewer')
  const stage = await viewer.locator('.av-stage').boundingBox()
  await page.mouse.click(stage!.x + 8, stage!.y + 8)
  const divider = await viewer.locator('.av-divider').boundingBox()
  await page.mouse.move(divider!.x + divider!.width / 2, divider!.y + divider!.height / 2)
  await page.mouse.down()
  await page.mouse.move(divider!.x + 50, divider!.y + divider!.height / 2, { steps: 6 })
  await page.mouse.up()
  await viewer.getByRole('slider', { name: '原始图像显示比例' }).fill('68')
  await viewer.getByRole('button', { name: '原始图像', exact: true }).click()
  for (let count = 0; count < 3; count++) await viewer.getByRole('button', { name: '放大图像', exact: true }).click()
  await viewer.locator('.av-stage').scrollIntoViewIfNeeded()
  const zoomedStage = await viewer.locator('.av-stage').boundingBox()
  await page.mouse.move(zoomedStage!.x + zoomedStage!.width / 2, zoomedStage!.y + zoomedStage!.height / 2)
  await page.mouse.down()
  await page.mouse.move(zoomedStage!.x + zoomedStage!.width / 2 + 55, zoomedStage!.y + zoomedStage!.height / 2 + 20, { steps: 6 })
  await page.mouse.up()
  // A short settling period catches accidental asynchronous fetches from gestures.
  await page.waitForTimeout(150)
  expect(fixture.regionRequests).toHaveLength(0)
  await clickSlide(page, 0.55, 0.45)
  await expectSelectedPatch(page, 4096, 1024)
  expect(fixture.regionRequests).toHaveLength(1)
  expect(Math.abs(fixture.regionRequests[0].x - CANVAS.width * 0.55)).toBeLessThan(3)
  expect(Math.abs(fixture.regionRequests[0].y - CANVAS.height * 0.45)).toBeLessThan(3)
  await expect(viewer.getByRole('button', { name: '重置为适应画布' })).toContainText('195%')
  fixture.assertClean()
})

test('a new selection clears stale images and a late earlier response cannot replace the latest Patch', async ({ page, baseURL }) => {
  const fixture = await mockWsi(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  await clickSlide(page, 0.2, 0.3)
  await expectSelectedPatch(page, 1024, 1024)
  const oldReply = deferred<RegionResponse>()
  const newReply = deferred<RegionResponse>()
  fixture.setRegionHandler(point => point.x < CANVAS.width / 2 ? oldReply.promise : newReply.promise)
  await clickSlide(page, 0.3, 0.3)
  await expect.poll(() => fixture.regionRequests.length).toBe(2)
  await expect(page.locator('.artifact-section img')).toHaveCount(0)
  await clickSlide(page, 0.7, 0.6)
  await expect.poll(() => fixture.regionRequests.length).toBe(3)
  newReply.resolve(regionResponse(fixture.regionRequests[2]))
  await expectSelectedPatch(page, 5120, 2048)
  oldReply.resolve(regionResponse(fixture.regionRequests[1]))
  await page.waitForTimeout(150)
  await expectSelectedPatch(page, 5120, 2048)
  fixture.assertClean()
})

test('restoring the representative Patch and switching tasks discard manual selection and outstanding replies', async ({ page, baseURL }) => {
  const fixture = await mockWsi(page, baseURL, [wsiTask(), wsiTask({ id: OTHER_WSI_ID })])
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  await clickSlide(page, 0.2, 0.3)
  await expectSelectedPatch(page, 1024, 1024)
  await page.getByRole('button', { name: '恢复代表性 Patch', exact: true }).click()
  const strip = page.locator('.artifact-section')
  await expect(strip.getByRole('heading')).toHaveText('代表性 Patch 对比')
  await expect(strip.getByRole('img', { name: '原始 Patch', exact: true })).toHaveAttribute('src', new RegExp(`${PROXY}result/${WSI_ID}/original\\.png`))
  await expect(page.locator('.main-viewer .av-selection')).toHaveCount(0)
  const held = deferred<RegionResponse>()
  fixture.setRegionHandler(() => held.promise)
  await clickSlide(page, 0.3, 0.3)
  await expect.poll(() => fixture.regionRequests.length).toBe(2)
  await page.getByRole('button', { name: /selection-beta/ }).click()
  await expect(page.locator('.experiment-title h2')).toHaveText('selection-beta')
  held.resolve(regionResponse(fixture.regionRequests[1]))
  await expect(strip.getByRole('heading')).toHaveText('代表性 Patch 对比')
  await expect(strip.getByRole('img', { name: '原始 Patch', exact: true })).toHaveAttribute('src', new RegExp(`${PROXY}result/${OTHER_WSI_ID}/original\\.png`))
  await expect(page.locator('.main-viewer .av-selection')).toHaveCount(0)
  await page.getByRole('button', { name: /selection-alpha/ }).click()
  await expect(strip.getByRole('heading')).toHaveText('代表性 Patch 对比')
  await expect(page.getByRole('button', { name: '恢复代表性 Patch', exact: true })).toHaveCount(0)
  fixture.assertClean()
})

test('an unfinished selected region shows original and Base then refreshes reconstruction when the TIFF is ready', async ({ page, baseURL }) => {
  const running = wsiTask({ status: 'running', stage: 'reconstructing', elapsed_seconds: 10, processed: 4, progress: 0.125, preview_version: 1, results: null })
  const fixture = await mockWsi(page, baseURL, [running])
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  await clickSlide(page, 0.7, 0.6)
  await expectSelectedPatch(page, 5120, 2048, WSI_ID, false)
  await expect(page.locator('.artifact-section')).toContainText('整张 WSI 导出后自动补充')
  fixture.setTask(wsiTask({ preview_version: 2 }))
  await expect(page.locator('.experiment-heading .task-status')).toHaveText('已完成')
  await expectSelectedPatch(page, 5120, 2048)
  expect(fixture.regionRequests.length).toBeGreaterThanOrEqual(2)
  expect(fixture.regionRequests.every(point => Math.floor(point.x / PATCH_SIZE) === 5 && Math.floor(point.y / PATCH_SIZE) === 2)).toBe(true)
  fixture.assertClean()
})

test('a failed region read keeps stale images hidden and retry restores only the requested Patch', async ({ page, baseURL }) => {
  const fixture = await mockWsi(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  await clickSlide(page, 0.2, 0.3)
  await expectSelectedPatch(page, 1024, 1024)
  fixture.setRegionFailure('源切片暂时不可读取，请重试。')
  await clickSlide(page, 0.7, 0.6)
  const strip = page.locator('.artifact-section')
  await expect(strip.getByRole('alert')).toContainText('源切片暂时不可读取')
  await expect(strip.locator('img')).toHaveCount(0)
  await expect(strip.locator('.artifact-context')).toContainText('x=5120, y=2048')
  fixture.setRegionFailure()
  await strip.getByRole('button', { name: '重试区域读取', exact: true }).click()
  await expectSelectedPatch(page, 5120, 2048)
  await expect(strip.getByRole('alert')).toHaveCount(0)
  fixture.assertClean()
})

test('fullscreen fallback maps image clicks and Enter selects the visible canvas center', async ({ page, baseURL }) => {
  // Notebook iframes may deny the Fullscreen API; the portal must still map clicks.
  await page.addInitScript(() => {
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: () => Promise.reject(new Error('Fullscreen disabled in notebook iframe')) })
  })
  const fixture = await mockWsi(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  await page.locator('.main-viewer').getByRole('button', { name: '全屏查看', exact: true }).click()
  const fullscreen = page.getByRole('dialog', { name: '全切片预览', exact: true })
  await expect(fullscreen).toBeVisible()
  // The portal remounts its stage. Wait for ResizeObserver to apply the fitted
  // image geometry before sampling a coordinate for the subsequent click.
  await expect.poll(async () => {
    const stage = await fullscreen.locator('.av-stage').evaluate(node => ({ width: node.clientWidth, height: node.clientHeight }))
    const frame = await fullscreen.locator('.av-frame').boundingBox()
    return Math.abs(frame!.width - Math.min(stage.width - 48, (stage.height - 48) * 2))
  }).toBeLessThan(1)
  const frame = await fullscreen.locator('.av-frame').boundingBox()
  await page.mouse.click(frame!.x + frame!.width * 0.2, frame!.y + frame!.height * 0.3)
  await expectSelectedPatch(page, 1024, 1024)
  await fullscreen.getByRole('button', { name: '退出全屏查看', exact: true }).click()
  await expect(fullscreen).toHaveCount(0)
  const stage = page.locator('.main-viewer .av-stage')
  await stage.scrollIntoViewIfNeeded()
  await stage.focus()
  await stage.press('Enter')
  await expectSelectedPatch(page, 4096, 2048)
  fixture.assertClean()
})

test('360px mobile selection retains visible images, reset controls and no horizontal overflow', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const fixture = await mockWsi(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  await readySlide(page)
  await clickSlide(page, 0.2, 0.3)
  await expectSelectedPatch(page, 1024, 1024)
  await page.locator('.artifact-section').scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: '恢复代表性 Patch', exact: true })).toBeVisible()
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth)).toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: '恢复代表性 Patch', exact: true }).click()
  await expect(page.locator('.artifact-section').getByRole('heading')).toHaveText('代表性 Patch 对比')
  fixture.assertClean()
})
