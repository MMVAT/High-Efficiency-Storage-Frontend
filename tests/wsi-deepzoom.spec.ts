import { test, expect, type Page, type Locator } from '@playwright/test'
import type { Task } from '../src/lib/api'
import { PROXY, WSI_ID, mockWorkbench, wsiTask } from './workbench-fixture'

test.use({ reducedMotion: 'reduce' })
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }) })

// Both sources cover the same field: the original has twice as many pixels in
// each axis. Region selection always addresses the reconstruction canvas.
const CANVAS = { width: 4096, height: 2048 }
const ORIGINAL = { width: 8192, height: 4096 }
const TILE_SIZE = 256
const PATCH_SIZE = 1024
const SIGNATURES = { original: 'a'.repeat(24), reconstruction: 'b'.repeat(24) }
const SOURCE_NAMES = ['original', 'reconstruction'] as const
type SourceName = typeof SOURCE_NAMES[number]
type TileRequest = { source: SourceName; level: number; x: number; y: number; path: string }
type RegionRequest = { x: number; y: number }

function taskSnapshot(overrides: Partial<Task> = {}) {
  return wsiTask({ canvas: CANVAS, processed: 8, total: 8,
    sample: { index: 1, x: 0, y: 0, selection: 'representative', valid_width: PATCH_SIZE, valid_height: PATCH_SIZE }, ...overrides })
}

/** Geometric SVG tile fixtures test the real OSD renderer, not image quality. */
function geometryImage(width: number, height: number, source: SourceName, caption = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${source === 'original' ? '#deb1c9' : '#bcb3d5'}"/><path d="M0 0L${width} ${height}M${width} 0L0 ${height}" stroke="#775382" stroke-width="2"/><text x="8" y="20" fill="#57395f" font-size="12">${caption}</text></svg>`
}

async function mockDeepZoom(page: Page, baseURL: string | undefined, initialTask = taskSnapshot(), initiallyReady = true, geometry = { canvas: CANVAS, original: ORIGINAL }) {
  const fixture = await mockWorkbench(page, baseURL, [initialTask])
  const tiles: TileRequest[] = []
  const regions: RegionRequest[] = []
  const metadataRequests: string[] = []
  const violations: string[] = []
  let reconstructionReady = initiallyReady
  const sourceFor = (source: SourceName) => {
    const dimensions = source === 'original' ? geometry.original : geometry.canvas
    const ready = source === 'original' || reconstructionReady
    return { available: ready, status: ready ? 'ready' : 'preparing', ...dimensions, tile_size: TILE_SIZE, tile_overlap: 0, signature: SIGNATURES[source],
      max_level: Math.ceil(Math.log2(Math.max(dimensions.width, dimensions.height))),
      mpp: source === 'original' ? .25 : .5, kind: source === 'original' ? 'wsi' : 'reconstruction',
      ...(ready ? { url_template: `/api/wsi/${WSI_ID}/deepzoom/${source}/{level}/{x}_{y}.jpg?v=${SIGNATURES[source]}` } : { progress: { completed: 2, total: 5, fraction: .4 } }) }
  }
  await page.route('**/api/wsi/*/deepzoom**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET' || !url.pathname.startsWith(PROXY)) violations.push(`${request.method()} ${url.pathname}`)
    const relative = url.pathname.startsWith(PROXY) ? url.pathname.slice(PROXY.length) : url.pathname.slice(1)
    if (relative === `api/wsi/${WSI_ID}/deepzoom`) {
      metadataRequests.push(url.pathname)
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ task_id: WSI_ID, canvas: geometry.canvas,
        sources: { original: sourceFor('original'), reconstruction: sourceFor('reconstruction') } }) })
    }
    const match = relative.match(/^api\/wsi\/([^/]+)\/deepzoom\/(original|reconstruction)\/(\d+)\/(\d+)_(\d+)\.jpg$/)
    if (!match || match[1] !== WSI_ID) {
      violations.push(`unknown deep-zoom endpoint: ${url.pathname}`)
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Unknown fixture tile"}' })
    }
    const source = match[2] as SourceName
    const [level, x, y] = match.slice(3).map(Number)
    const description = sourceFor(source)
    const downsample = 2 ** (description.max_level - level)
    const levelWidth = Math.ceil(description.width / downsample)
    const levelHeight = Math.ceil(description.height / downsample)
    const width = Math.min(TILE_SIZE, levelWidth - x * TILE_SIZE)
    const height = Math.min(TILE_SIZE, levelHeight - y * TILE_SIZE)
    if (!description.available || level < 0 || level > description.max_level || width <= 0 || height <= 0) {
      violations.push(`invalid pyramid tile: ${source}/${level}/${x}_${y}`)
      return route.fulfill({ status: 404, body: 'Invalid fixture tile' })
    }
    if (url.searchParams.get('v') !== SIGNATURES[source]) violations.push('tile source version was lost')
    tiles.push({ source, level, x, y, path: url.pathname + url.search })
    return route.fulfill({ contentType: 'image/svg+xml', body: geometryImage(width, height, source, `${source} L${level} ${x},${y}`) })
  })
  await page.route('**/api/wsi/*/region**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() !== 'GET' || !url.pathname.startsWith(PROXY)) violations.push(`${request.method()} ${url.pathname}`)
    const x = Number(url.searchParams.get('x')), y = Number(url.searchParams.get('y'))
    const snappedX = Math.floor(x / PATCH_SIZE) * PATCH_SIZE
    const snappedY = Math.floor(y / PATCH_SIZE) * PATCH_SIZE
    const artifact = url.pathname.match(/\/region\/(original|base|reconstruction)\.png$/)
    if (artifact) return route.fulfill({ contentType: 'image/svg+xml', body: geometryImage(PATCH_SIZE, PATCH_SIZE, artifact[1] === 'reconstruction' ? 'reconstruction' : 'original') })
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= geometry.canvas.width || y >= geometry.canvas.height) violations.push(`invalid region coordinate ${x},${y}`)
    regions.push({ x, y })
    const root = `/api/wsi/${WSI_ID}/region`
    const query = `?x=${snappedX}&y=${snappedY}`
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ task_id: WSI_ID, canvas: geometry.canvas,
      sample: { index: snappedY / PATCH_SIZE * Math.ceil(geometry.canvas.width / PATCH_SIZE) + snappedX / PATCH_SIZE + 1, x: snappedX, y: snappedY, selection: 'manual', valid_width: PATCH_SIZE, valid_height: PATCH_SIZE },
      artifacts: { original_url: `${root}/original.png${query}`, base_url: `${root}/base.png${query}`, ...(reconstructionReady ? { reconstruction_url: `${root}/reconstruction.png${query}` } : {}) },
      reconstruction_available: reconstructionReady }) })
  })
  await page.route(`**/result/${WSI_ID}/wsi_*preview.jpg*`, route => route.fulfill({ contentType: 'image/svg+xml', body: geometryImage(800, 400, route.request().url().includes('original') ? 'original' : 'reconstruction') }))
  return { ...fixture, tiles, regions, metadataRequests,
    setReady: (ready: boolean) => { reconstructionReady = ready },
    assertClean: () => {
      fixture.assertClean()
      expect(violations, 'deep-zoom requests retain the proxy, version and valid pyramid bounds').toEqual([])
      expect(fixture.requests.filter(request => request.method === 'POST'), 'viewing must not submit inference').toEqual([])
    },
  }
}

async function readyViewer(page: Page, reconstruction = true) {
  const viewer = page.locator('.wsi-deepzoom-viewer')
  const stage = viewer.locator('.wdz-stage')
  await expect(viewer).toBeVisible()
  await expect(stage).toHaveAttribute('data-native-original', 'true')
  await expect(stage).toHaveAttribute('data-native-reconstruction', reconstruction ? 'true' : 'false')
  await expect(viewer.locator('.openseadragon-container').first()).toBeVisible()
  await expect.poll(async () => Number(await stage.getAttribute('data-zoom-native'))).toBeGreaterThan(0)
  for (const attribute of ['data-center-x', 'data-center-y']) await expect(stage).toHaveAttribute(attribute, /[0-9]/)
  await stage.scrollIntoViewIfNeeded()
  return { viewer, stage }
}

async function viewport(stage: Locator) {
  return stage.evaluate(node => ({ zoom: Number(node.getAttribute('data-zoom-native')),
    x: Number(node.getAttribute('data-center-x')), y: Number(node.getAttribute('data-center-y')) }))
}

async function clickCenter(stage: Locator, page: Page) {
  await stage.scrollIntoViewIfNeeded()
  const bounds = await stage.boundingBox()
  // Stay just inside the lower-right center Patch, away from a grid boundary.
  await page.mouse.click(bounds!.x + bounds!.width / 2 + 6, bounds!.y + bounds!.height / 2 + 6)
}

async function assertViewportUnchanged(stage: Locator, before: Awaited<ReturnType<typeof viewport>>) {
  await expect.poll(async () => {
    const after = await viewport(stage)
    return Math.max(Math.abs(after.zoom - before.zoom), Math.abs(after.x - before.x), Math.abs(after.y - before.y))
  }).toBeLessThan(.0001)
}

test('the tile renderer is downloaded only when a slide has a native image source', async ({ page, baseURL }) => {
  const fixture = await mockDeepZoom(page, baseURL)
  const metadataPath = `**/api/wsi/${WSI_ID}/deepzoom`
  const unavailable = { available: false, status: 'unavailable' }
  await page.route(metadataPath, route => route.fulfill({ json: {
    task_id: WSI_ID, canvas: CANVAS, sources: { original: unavailable, reconstruction: unavailable },
  } }))
  const rendererScripts = () => fixture.requests.filter(({ path }) => /\/assets\/openseadragon[^/]*\.js$/.test(path))
  await page.goto(`${PROXY}#/patch`)
  await expect(page.locator('.input-form')).toBeVisible()
  expect(rendererScripts()).toHaveLength(0)
  await page.getByRole('tab', { name: 'WSI 任务', exact: true }).click()
  const retry = page.getByRole('button', { name: '重试高清浏览' })
  await expect(retry).toBeVisible()
  expect(rendererScripts()).toHaveLength(0)
  await page.unroute(metadataPath)
  await retry.click()
  await readyViewer(page)
  expect(rendererScripts()).toHaveLength(1)
  fixture.assertClean()
})

test('a tile renderer download error leaves the thumbnail and a page reload action available', async ({ page, baseURL }) => {
  const fixture = await mockDeepZoom(page, baseURL)
  await page.route(/\/assets\/openseadragon[^/]*\.js$/, route => route.abort('failed'), { times: 1 })
  await page.goto(`${PROXY}#/wsi`)
  const reload = page.getByRole('button', { name: '重新加载页面' })
  await expect(reload).toBeVisible()
  await expect(page.locator('.wdz-fallback .artifact-viewer')).toBeVisible()
  await reload.click()
  await readyViewer(page)
  fixture.assertClean()
})

test('native pyramids request finer tiles on zoom and both source resolutions select the same canvas Patch', async ({ page, baseURL }) => {
  const fixture = await mockDeepZoom(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  const { viewer, stage } = await readyViewer(page)
  await expect.poll(() => fixture.tiles.filter(tile => tile.source === 'original').length).toBeGreaterThan(0)
  await expect.poll(() => fixture.tiles.filter(tile => tile.source === 'reconstruction').length).toBeGreaterThan(0)
  const initialLevel = Math.max(...fixture.tiles.filter(tile => tile.source === 'original').map(tile => tile.level))
  const initialView = await viewport(stage)
  for (let index = 0; index < 6; index++) await viewer.getByRole('button', { name: '放大图像', exact: true }).click()
  await expect.poll(async () => (await viewport(stage)).zoom).toBeGreaterThan(initialView.zoom * 2)
  await expect.poll(() => Math.max(...fixture.tiles.filter(tile => tile.source === 'original').map(tile => tile.level))).toBeGreaterThan(initialLevel)
  await viewer.getByRole('button', { name: '重置为适应画布', exact: true }).click()
  for (const mode of ['原始图像', '重建图像']) {
    await viewer.getByRole('button', { name: mode, exact: true }).click()
    await clickCenter(stage, page)
    await expect(page.locator('.artifact-section .artifact-context')).toContainText('x=2048, y=1024')
    const selected = fixture.regions[fixture.regions.length - 1]
    expect(selected.x).toBeGreaterThanOrEqual(CANVAS.width / 2)
    expect(selected.x).toBeLessThan(CANVAS.width / 2 + PATCH_SIZE)
    expect(selected.y).toBeGreaterThanOrEqual(CANVAS.height / 2)
    expect(selected.y).toBeLessThan(CANVAS.height / 2 + PATCH_SIZE)
    await expect(page.locator('.artifact-section').getByRole('img', { name: '原始 Patch', exact: true })).toHaveAttribute('src', /region\/original\.png\?x=2048&y=1024/)
  }
  await expect(viewer.locator('.wdz-selection').first()).toBeVisible()
  expect(fixture.metadataRequests.length).toBeGreaterThan(0)
  fixture.assertClean()
})

test('pan and divider gestures do not select a Patch and polling or language changes retain the viewport and split', async ({ page, baseURL }) => {
  const fixture = await mockDeepZoom(page, baseURL, taskSnapshot({ status: 'running', stage: 'downstream', elapsed_seconds: 10 }))
  await page.goto(`${PROXY}#/wsi`)
  const { viewer, stage } = await readyViewer(page)
  for (let index = 0; index < 3; index++) await viewer.getByRole('button', { name: '放大图像', exact: true }).click()
  const bounds = await stage.boundingBox()
  await page.mouse.move(bounds!.x + bounds!.width * .4, bounds!.y + bounds!.height * .5)
  await page.mouse.down()
  await page.mouse.move(bounds!.x + bounds!.width * .4 + 45, bounds!.y + bounds!.height * .5 + 20, { steps: 8 })
  await page.mouse.up()
  const divider = await viewer.locator('.wdz-divider').boundingBox()
  await page.mouse.move(divider!.x + divider!.width / 2, divider!.y + divider!.height / 2)
  await page.mouse.down()
  await page.mouse.move(divider!.x + 30, divider!.y + divider!.height / 2, { steps: 6 })
  await page.mouse.up()
  await viewer.getByRole('slider', { name: '原始图像显示比例' }).fill('68')
  await page.waitForTimeout(250)
  expect(fixture.regions).toEqual([])
  const before = await viewport(stage)
  const nativeNode = await viewer.locator('.wdz-canvas').first().elementHandle()
  fixture.setTask(taskSnapshot({ status: 'running', stage: 'downstream', elapsed_seconds: 20, preview_version: 5 }))
  await expect(page.locator('.pipeline-timing')).toContainText('20s')
  await assertViewportUnchanged(stage, before)
  await expect(viewer.getByRole('slider', { name: '原始图像显示比例' })).toHaveValue('68')
  await page.evaluate(() => {
    localStorage.setItem('histocodec.language', 'en')
    window.dispatchEvent(new StorageEvent('storage', { key: 'histocodec.language', newValue: 'en', storageArea: localStorage }))
  })
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(viewer.getByRole('slider', { name: 'Original image visibility' })).toHaveValue('68')
  await assertViewportUnchanged(stage, before)
  expect(await nativeNode!.evaluate(node => node.isConnected), 'language updates must not recreate the native viewer').toBe(true)
  expect(fixture.regions).toEqual([])
  fixture.assertClean()
})

test('a preparing reconstruction is labelled as a thumbnail and upgrades to native tiles without resetting inspection', async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('histocodec.language', 'en'))
  const fixture = await mockDeepZoom(page, baseURL, taskSnapshot({ status: 'running', stage: 'exporting', elapsed_seconds: 10, results: null }), false)
  await page.goto(`${PROXY}#/wsi`)
  const { viewer, stage } = await readyViewer(page, false)
  await expect(viewer).toContainText(/Reconstruction thumbnail/)
  await expect.poll(() => fixture.tiles.filter(tile => tile.source === 'original').length).toBeGreaterThan(0)
  expect(fixture.tiles.filter(tile => tile.source === 'reconstruction')).toEqual([])
  for (let index = 0; index < 3; index++) await viewer.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await viewer.getByRole('slider', { name: 'Original image visibility' }).fill('61')
  await page.waitForTimeout(250)
  const before = await viewport(stage)
  await clickCenter(stage, page)
  await expect(page.locator('.artifact-section')).toContainText('The original and Base are ready')
  fixture.setReady(true)
  fixture.setTask(taskSnapshot({ status: 'running', stage: 'downstream', elapsed_seconds: 20, preview_version: 5 }))
  await expect(stage).toHaveAttribute('data-native-reconstruction', 'true')
  await expect.poll(() => fixture.tiles.filter(tile => tile.source === 'reconstruction').length).toBeGreaterThan(0)
  await expect(viewer).not.toContainText(/Reconstruction thumbnail/)
  await assertViewportUnchanged(stage, before)
  await expect(viewer.getByRole('slider', { name: 'Original image visibility' })).toHaveValue('61')
  await expect(page.locator('.artifact-section').getByRole('img', { name: 'Reconstruction', exact: true })).toHaveAttribute('src', /region\/reconstruction\.png\?x=2048&y=1024/)
  await expect(page.locator('.experiment-heading .task-status')).toHaveText('Running')
  fixture.assertClean()
})

test('360px native viewing keeps bilingual controls reachable and fullscreen fallback maps the selected region', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.addInitScript(() => {
    localStorage.setItem('histocodec.language', 'en')
    Element.prototype.requestFullscreen = () => Promise.reject(new Error('Notebook iframe does not permit fullscreen'))
  })
  const fixture = await mockDeepZoom(page, baseURL)
  await page.goto(`${PROXY}#/wsi`)
  const { viewer, stage } = await readyViewer(page)
  for (const name of ['Original', 'Reconstruction', 'Compare', 'Zoom in', 'Zoom out', 'Reset to fit canvas']) {
    const button = viewer.getByRole('button', { name, exact: true })
    await expect(button).toBeVisible()
    await button.click({ trial: true })
  }
  expect(await viewer.innerText()).not.toMatch(/\p{Script=Han}/u)
  await viewer.getByRole('button', { name: 'Original', exact: true }).click()
  await clickCenter(stage, page)
  await expect(page.locator('.artifact-section .artifact-context')).toContainText('x=2048, y=1024')
  await viewer.getByRole('button', { name: 'View fullscreen', exact: true }).click()
  const fullscreen = page.getByRole('dialog', { name: 'Whole-slide preview', exact: true })
  await expect(fullscreen).toBeVisible()
  const fullStage = fullscreen.locator('.wdz-stage')
  await expect(fullStage).toHaveAttribute('data-native-original', 'true')
  await fullscreen.getByRole('button', { name: 'Reset to fit canvas', exact: true }).click()
  await clickCenter(fullStage, page)
  await expect(page.locator('.artifact-section .artifact-context')).toContainText('x=2048, y=1024')
  await page.keyboard.press('Escape')
  await expect(fullscreen).toHaveCount(0)
  await expect(stage).toHaveAttribute('data-native-original', 'true')
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath('wsi-native-mobile.png') })
  fixture.assertClean()
})

test('comparison paints both sources after the original reaches native scale and the reconstruction was hidden', async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem('histocodec.home-motion', 'play'))
  const canvas = { width: 50592, height: 37216 }
  const fixture = await mockDeepZoom(page, baseURL, taskSnapshot({ canvas }), true, { canvas, original: { width: 101184, height: 74432 } })
  await page.goto(`${PROXY}#/wsi`)
  const { viewer, stage } = await readyViewer(page)
  await viewer.getByRole('button', { name: '原始图像', exact: true }).click()
  await expect(stage).toHaveAttribute('data-mode', 'original')
  for (let index = 0; index < 18 && (await viewport(stage)).zoom < .9; index++) {
    const zoom = viewer.getByRole('button', { name: '放大图像', exact: true })
    await expect(zoom).toBeEnabled()
    await zoom.click()
    // Observe the actual viewport update before deciding whether another step is needed.
    await expect.poll(async () => Number(await stage.getAttribute('data-zoom-native'))).toBeGreaterThan(0)
    await page.waitForTimeout(40)
  }
  await expect.poll(async () => (await viewport(stage)).zoom).toBeGreaterThanOrEqual(.9)

  async function paintedSamples() {
    return viewer.locator('.wdz-canvas canvas').evaluateAll(nodes => {
      const canvas = nodes.find(node => node instanceof HTMLCanvasElement && node.width > 0 && node.height > 0 && node.getBoundingClientRect().width > 0) as HTMLCanvasElement | undefined
      if (!canvas) return { leftPink: 0, rightPink: 0, rightReconstruction: 0, sampled: 0 }
      const context = canvas.getContext('2d')
      if (!context) return { leftPink: 0, rightPink: 0, rightReconstruction: 0, sampled: 0 }
      const colors = { pink: [222, 177, 201], reconstruction: [188, 179, 213] }
      let leftPink = 0, rightPink = 0, rightReconstruction = 0
      for (const x of [.12, .22, .32]) for (const y of [.32, .47, .62, .77]) {
        const pixel = context.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data
        if (pixel[3] > 240 && colors.pink.reduce((distance, value, channel) => distance + Math.abs(value - pixel[channel]), 0) < 25) leftPink++
      }
      for (const x of [.62, .72, .82]) for (const y of [.32, .47, .62, .77]) {
        const pixel = context.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data
        if (pixel[3] > 240 && colors.pink.reduce((distance, value, channel) => distance + Math.abs(value - pixel[channel]), 0) < 25) rightPink++
        if (pixel[3] > 240 && colors.reconstruction.reduce((distance, value, channel) => distance + Math.abs(value - pixel[channel]), 0) < 25) rightReconstruction++
      }
      return { leftPink, rightPink, rightReconstruction, sampled: 12 }
    })
  }

  // Establish that the native original is painted across the image before its
  // right-hand side is clipped. Network requests alone cannot establish this.
  await expect.poll(async () => Math.min((await paintedSamples()).leftPink, (await paintedSamples()).rightPink), { message: 'the native original must be painted before comparison' }).toBeGreaterThanOrEqual(8)
  await viewer.getByRole('button', { name: '对比', exact: true }).click()
  await viewer.getByRole('slider', { name: '原始图像显示比例' }).fill('45')
  await expect(stage).toHaveAttribute('data-mode', 'compare')
  await expect.poll(async () => (await paintedSamples()).leftPink, { message: 'the left comparison side must retain original tissue pixels' }).toBeGreaterThanOrEqual(8)
  await expect.poll(async () => (await paintedSamples()).rightReconstruction, { message: 'the right comparison side must paint reconstruction pixels even when it is magnified beyond native resolution' }).toBeGreaterThanOrEqual(8)
  await expect.poll(async () => (await viewport(stage)).zoom, { message: 'restoring the reconstruction must not zoom the original out' }).toBeGreaterThanOrEqual(.9)
  fixture.assertClean()
})
