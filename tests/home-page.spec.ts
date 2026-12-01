import { test, expect, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { PROXY, mockWorkbench } from './workbench-fixture'

// Real software WebGL exercises shader compilation and texture rendering even
// on CI machines without a physical graphics device.
const executablePath = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  '/root/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
  '/tmp/quant-agent-playwright-chromium-1187/chrome-linux/chrome',
].find((candidate): candidate is string => Boolean(candidate && existsSync(candidate)))
test.use({ launchOptions: { executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } })

type SceneStats = { draws: number; sampledPixels: number; coloredPixels: number }
async function instrumentScene(page: Page, disableWebGL = false) {
  await page.addInitScript(({ disabled }) => {
    const stats = { draws: 0, sampledPixels: 0, coloredPixels: 0 }
    Object.defineProperty(window, '__homeSceneStats', { value: stats })
    if (disabled) {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind: string, ...args: unknown[]) {
        if (kind === 'webgl' || kind === 'webgl2' || kind === 'experimental-webgl') return null
        return Reflect.apply(getContext, this, [kind, ...args])
      } as typeof getContext
      return
    }
    const original = WebGLRenderingContext.prototype.drawArrays
    WebGLRenderingContext.prototype.drawArrays = function (mode, first, count) {
      original.call(this, mode, first, count)
      if (!(this.canvas instanceof HTMLCanvasElement) || !this.canvas.classList.contains('liquid-wsi-canvas')) return
      stats.draws++
      if (stats.sampledPixels) return
      const pixels = new Uint8Array(this.drawingBufferWidth * this.drawingBufferHeight * 4)
      this.readPixels(0, 0, this.drawingBufferWidth, this.drawingBufferHeight, this.RGBA, this.UNSIGNED_BYTE, pixels)
      // Inspect actual RGBA output immediately after draw, before the default
      // drawing buffer is discarded. A blank/transparent shader cannot pass.
      for (let i = 0; i < pixels.length; i += 64) {
        if (pixels[i + 3] > 32) {
          stats.sampledPixels++
          if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 4) stats.coloredPixels++
        }
      }
    }
  }, { disabled: disableWebGL })
}

async function sceneStats(page: Page): Promise<SceneStats> {
  return page.evaluate(() => (window as unknown as { __homeSceneStats: SceneStats }).__homeSceneStats)
}

async function readyHome(page: Page) {
  await expect(page.locator('.home-page h1')).toBeVisible()
  const texture = page.locator('.liquid-wsi-fallback')
  await expect.poll(() => texture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 100 && img.naturalHeight > 100)).toBe(true)
}

async function expectStill(page: Page) {
  // Permit the single final frame which applies pause, resize or visibility.
  await page.waitForTimeout(250)
  const before = (await sceneStats(page)).draws
  await page.waitForTimeout(450)
  expect((await sceneStats(page)).draws, 'paused renderer must release its continuous drawing loop').toBe(before)
}

test('homepage serves the real WSI under the IDE proxy and has independent Patch, method and WSI entrances', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/`)
  await readyHome(page)
  expect(fixture.requests.some(request => request.path.startsWith(`${PROXY}assets/`) && /\.jpe?g$/.test(request.path))).toBe(true)
  await expect(page.locator('.site-header a[href^="https://github.com/"]')).toHaveAttribute('target', '_blank')
  await page.locator('.home-primary-cta').click()
  await expect(page).toHaveURL(new RegExp(`${PROXY}#/patch$`))
  await expect(page.getByRole('tab', { name: 'Patch 实验' })).toHaveAttribute('aria-selected', 'true')
  await page.goto(`${PROXY}#/`)
  await readyHome(page)
  await page.locator('.home-secondary-cta').click()
  await expect(page).toHaveURL(new RegExp(`${PROXY}#/method$`))
  await expect(page.locator('.workbench')).toHaveCount(0)
  await page.goto(`${PROXY}#/`)
  await readyHome(page)
  const wsiEntrance = page.locator('.home-pathway[href="#/wsi"]')
  await wsiEntrance.scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => window.scrollY), 'lower homepage entrance exercises a scrolled document').toBeGreaterThan(0)
  await wsiEntrance.click()
  await expect(page).toHaveURL(new RegExp(`${PROXY}#/wsi$`))
  await expect(page.getByRole('tab', { name: 'WSI 任务' })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => page.evaluate(() => window.scrollY), { message: 'new workbench route should begin at the top' }).toBe(0)
  fixture.assertClean()
})

test('homepage content and actions fit mobile, tablet and desktop widths', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/`)
  await readyHome(page)
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
    for (const selector of ['.site-brand', '.site-nav', '.home-primary-cta', '.home-secondary-cta', '.home-motion-control', '.home-pathways']) {
      const bounds = await page.locator(selector).boundingBox()
      expect(bounds, `${selector} must have a visible layout at ${width}px`).not.toBeNull()
      expect(bounds!.x, `${selector} left edge at ${width}px`).toBeGreaterThanOrEqual(-1)
      expect(bounds!.x + bounds!.width, `${selector} right edge at ${width}px`).toBeLessThanOrEqual(width + 1)
    }
  }
  fixture.assertClean()
})

test('the WSI shader renders colored pixels, pauses, resumes and stops after leaving home', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 760, height: 1000 })
  await instrumentScene(page)
  const fixture = await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/`)
  await readyHome(page)
  await expect.poll(async () => (await sceneStats(page)).draws).toBeGreaterThan(1)
  expect((await sceneStats(page)).coloredPixels, 'real tissue material must produce nonempty colored output').toBeGreaterThan(20)
  await expect(page.locator('.liquid-wsi-canvas')).toHaveCSS('opacity', '1')
  const control = page.locator('.home-motion-control')
  await control.click()
  await expect(control).toHaveAttribute('aria-pressed', 'true')
  await expectStill(page)
  const pausedDraws = (await sceneStats(page)).draws
  await control.click()
  await expect(control).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await sceneStats(page)).draws).toBeGreaterThan(pausedDraws + 1)
  await page.locator('.home-primary-cta').click()
  await expect(page.locator('.liquid-wsi-canvas')).toHaveCount(0)
  await expectStill(page)
  fixture.assertClean()
})

test('reduced motion renders the WSI once and keeps the background still', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 760, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await instrumentScene(page)
  const fixture = await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/`)
  await readyHome(page)
  await expect.poll(async () => (await sceneStats(page)).coloredPixels).toBeGreaterThan(20)
  await expect(page.locator('.home-motion-control')).toBeEnabled()
  await expect(page.locator('.home-motion-control')).toHaveAttribute('aria-label', '开启全站动画')
  await expect(page.locator('.home-motion-control')).toHaveAttribute('aria-pressed', 'true')
  await expectStill(page)
  const beforePointer = (await sceneStats(page)).draws
  await page.mouse.move(100, 200)
  await page.mouse.move(600, 500)
  await expectStill(page)
  expect((await sceneStats(page)).draws).toBe(beforePointer)
  fixture.assertClean()
})

test('without WebGL a visible decoded WSI remains and workbench navigation works', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await instrumentScene(page, true)
  const fixture = await mockWorkbench(page, baseURL)
  await page.goto(`${PROXY}#/`)
  await readyHome(page)
  const fallback = page.locator('.liquid-wsi-fallback')
  await expect(fallback).toBeVisible()
  expect(await fallback.evaluate(node => Number(getComputedStyle(node).opacity))).toBeGreaterThan(.1)
  await expect(page.locator('.liquid-wsi-canvas')).toHaveCSS('opacity', '0')
  expect((await sceneStats(page)).draws).toBe(0)
  await page.locator('.home-primary-cta').click()
  await expect(page.getByRole('tab', { name: 'Patch 实验' })).toHaveAttribute('aria-selected', 'true')
  fixture.assertClean()
})
