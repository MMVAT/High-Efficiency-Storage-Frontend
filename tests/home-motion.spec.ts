import { test, expect, type Locator, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { PROXY, mockWorkbench } from './workbench-fixture'

const executablePath = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  '/root/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
  '/tmp/quant-agent-playwright-chromium-1187/chrome-linux/chrome',
].find((candidate): candidate is string => Boolean(candidate && existsSync(candidate)))
test.use({ launchOptions: { executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } })

async function countSceneFrames(page: Page, noWebGL = false) {
  await page.addInitScript(({ disabled }) => {
    const counter = { draws: 0 }
    Object.defineProperty(window, '__motionFrames', { value: counter })
    if (disabled) {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind: string, ...args: unknown[]) {
        if (kind === 'webgl' || kind === 'webgl2' || kind === 'experimental-webgl') return null
        return Reflect.apply(getContext, this, [kind, ...args])
      } as typeof getContext
    }
    const drawArrays = WebGLRenderingContext.prototype.drawArrays
    WebGLRenderingContext.prototype.drawArrays = function (mode, first, count) {
      drawArrays.call(this, mode, first, count)
      if (this.canvas instanceof HTMLCanvasElement && this.canvas.classList.contains('liquid-wsi-canvas')) counter.draws++
    }
  }, { disabled: noWebGL })
}

async function sceneFrames(page: Page) {
  return page.evaluate(() => (window as unknown as { __motionFrames: { draws: number } }).__motionFrames.draws)
}

async function continuousAnimations(locator: Locator) {
  return locator.evaluate(node => node.getAnimations({ subtree: true })
    .filter(animation => animation.effect?.getTiming().iterations === Infinity)
    .map(animation => animation.playState))
}

async function readyHome(page: Page) {
  await expect(page.locator('.home-page h1')).toBeVisible()
  await expect.poll(() => page.locator('.liquid-wsi-fallback').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 100)).toBe(true)
}

test('one pause control stops decorative motion and WSI rendering, then resumes both', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1000, height: 900 })
  await countSceneFrames(page)
  const fixture = await mockWorkbench(page, baseURL)
  try {
    await page.goto(`${PROXY}#/`)
    await readyHome(page)
    const home = page.locator('.home-page')
    await expect.poll(() => sceneFrames(page)).toBeGreaterThan(1)
    await expect.poll(async () => (await continuousAnimations(home)).filter(state => state === 'running').length).toBeGreaterThan(0)

    await page.locator('.home-motion-control').click()
    await expect(home).toHaveAttribute('data-motion', 'paused')
    await expect.poll(async () => (await continuousAnimations(home)).every(state => state !== 'running')).toBe(true)
    // Allow the final frame which applies the pause before measuring inactivity.
    await page.waitForTimeout(250)
    const pausedFrames = await sceneFrames(page)
    await page.waitForTimeout(450)
    expect(await sceneFrames(page)).toBe(pausedFrames)

    await page.locator('.home-pathway-shell').first().scrollIntoViewIfNeeded()
    await expect.poll(async () => (await continuousAnimations(home)).every(state => state !== 'running'), { message: 'scrolling into a new section must retain the global pause' }).toBe(true)
    await page.locator('.home-motion-control').click()
    await expect(home).toHaveAttribute('data-motion', 'playing')
    await expect.poll(async () => (await continuousAnimations(home)).some(state => state === 'running')).toBe(true)
    await expect.poll(() => sceneFrames(page)).toBeGreaterThan(pausedFrames + 1)
    fixture.assertClean()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('pathways reveal on scroll, animate while visible, and release their loops offscreen', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1100, height: 800 })
  const fixture = await mockWorkbench(page, baseURL)
  try {
    await page.goto(`${PROXY}#/`)
    await readyHome(page)
    const shell = page.locator('.home-pathway-shell').first()
    const art = shell.locator('.home-pathway-art')
    await expect(shell).toHaveAttribute('data-visible', 'false')
    await expect.poll(async () => (await continuousAnimations(art)).every(state => state !== 'running')).toBe(true)

    await shell.scrollIntoViewIfNeeded()
    await expect(shell).toHaveAttribute('data-visible', 'true')
    await expect(shell).toHaveCSS('opacity', '1')
    await expect.poll(async () => (await continuousAnimations(art)).some(state => state === 'running')).toBe(true)
    await expect(shell.locator('h3')).toBeVisible()

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await expect(shell).toHaveAttribute('data-visible', 'false')
    await expect.poll(async () => (await continuousAnimations(art)).every(state => state !== 'running')).toBe(true)
    fixture.assertClean()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('magnetic and spotlight interactions preserve all three destination links', async ({ page, baseURL }) => {
  const fixture = await mockWorkbench(page, baseURL)
  try {
    for (const [selector, destination] of [
      ['.home-primary-cta', 'patch'],
      ['.home-secondary-cta', 'method'],
      ['.home-pathway[href="#/wsi"]', 'wsi'],
    ]) {
      await page.goto(`${PROXY}#/`)
      await readyHome(page)
      const link = page.locator(selector)
      await link.scrollIntoViewIfNeeded()
      await link.hover({ position: { x: 24, y: 20 } })
      await link.click()
      await expect(page).toHaveURL(new RegExp(`${PROXY}#/${destination}$`))
      await expect(page.locator('.home-page')).toHaveCount(0)
    }
    fixture.assertClean()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('reduced motion keeps revealed content readable and decorations static', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await mockWorkbench(page, baseURL)
  try {
    await page.goto(`${PROXY}#/`)
    await readyHome(page)
    const home = page.locator('.home-page')
    await expect(home).toHaveAttribute('data-motion', 'paused')
    await expect(page.locator('.home-motion-control')).toBeEnabled()
    await expect(page.locator('.home-motion-control')).toHaveAttribute('aria-label', '开启全站动画')
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(/存储更轻.*信息长存/)
    for (const word of await page.locator('.home-title-word').all()) await expect(word).toHaveCSS('opacity', '1')

    const firstCard = page.locator('.home-pathway').first()
    await firstCard.scrollIntoViewIfNeeded()
    await expect(firstCard.locator('h3')).toBeVisible()
    await expect.poll(async () => (await continuousAnimations(home)).every(state => state !== 'running')).toBe(true)
    const transformBefore = await firstCard.evaluate(node => getComputedStyle(node).transform)
    await firstCard.hover({ position: { x: 20, y: 20 } })
    await page.waitForTimeout(250)
    expect(await firstCard.evaluate(node => getComputedStyle(node).transform)).toBe(transformBefore)
    fixture.assertClean()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('a visitor can enable animation despite reduced motion and the choice survives refresh', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await countSceneFrames(page)
  const fixture = await mockWorkbench(page, baseURL)
  try {
    await page.goto(`${PROXY}#/`)
    await readyHome(page)
    const home = page.locator('.home-page')
    const control = page.locator('.home-motion-control')
    await expect(home).toHaveAttribute('data-motion', 'paused')
    await expect(control).toBeEnabled()
    await expect.poll(() => sceneFrames(page)).toBeGreaterThan(0)
    const initialFrames = await sceneFrames(page)
    await page.waitForTimeout(350)
    expect(await sceneFrames(page)).toBe(initialFrames)
    await expect.poll(async () => (await continuousAnimations(home)).every(state => state !== 'running')).toBe(true)

    await control.click()
    await expect(home).toHaveAttribute('data-motion', 'playing')
    await expect(control).toHaveAttribute('aria-label', '暂停全站动画')
    await expect.poll(() => sceneFrames(page)).toBeGreaterThan(initialFrames + 1)
    await expect.poll(async () => (await continuousAnimations(home)).some(state => state === 'running')).toBe(true)
    const specimen = page.locator('.home-specimen-glass')
    const activeTransform = await specimen.evaluate(node => getComputedStyle(node).transform)
    await expect.poll(() => specimen.evaluate(node => getComputedStyle(node).transform), { message: 'explicit play must override both global and homepage reduced-motion CSS' }).not.toBe(activeTransform)
    expect(await specimen.evaluate(node => node.getAnimations().some(animation => Number(animation.effect?.getTiming().duration) > 1000))).toBe(true)
    await page.reload()
    await readyHome(page)
    await expect(home).toHaveAttribute('data-motion', 'playing')
    await expect.poll(() => sceneFrames(page)).toBeGreaterThan(1)
    await expect.poll(async () => (await continuousAnimations(home)).some(state => state === 'running')).toBe(true)

    await control.click()
    await expect(home).toHaveAttribute('data-motion', 'paused')
    await page.reload()
    await readyHome(page)
    await expect(home).toHaveAttribute('data-motion', 'paused')
    await expect(control).toHaveAttribute('aria-label', '开启全站动画')
    await expect.poll(async () => (await continuousAnimations(home)).every(state => state !== 'running')).toBe(true)
    fixture.assertClean()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('without WebGL the WSI photo moves, pauses, resumes and stops when offscreen', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await countSceneFrames(page, true)
  const fixture = await mockWorkbench(page, baseURL)
  try {
    await page.goto(`${PROXY}#/`)
    await readyHome(page)
    const scene = page.locator('.liquid-wsi-scene')
    const fallback = page.locator('.liquid-wsi-fallback')
    const transform = () => fallback.evaluate(node => getComputedStyle(node).transform)
    const control = page.locator('.home-motion-control')
    await expect(scene).toHaveAttribute('data-renderer', 'image')
    const initialTransform = await transform()
    await expect.poll(transform, { message: 'the fallback must animate the visible WSI image' }).not.toBe(initialTransform)
    expect(await sceneFrames(page)).toBe(0)
    await control.click()
    await expect(page.locator('.home-page')).toHaveAttribute('data-motion', 'paused')
    await page.waitForTimeout(150)
    const pausedTransform = await transform()
    await page.waitForTimeout(400)
    expect(await transform()).toBe(pausedTransform)
    await control.click()
    await expect.poll(transform).not.toBe(pausedTransform)

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
    await expect(page.locator('.home-stage')).toHaveAttribute('data-visible', 'false')
    await page.waitForTimeout(150)
    const offscreenTransform = await transform()
    await page.waitForTimeout(400)
    expect(await transform()).toBe(offscreenTransform)
    fixture.assertClean()
  } finally {
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test.describe('touch homepage', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true })

  test('new animation layers fit 360px and WSI entry remains tappable', async ({ page, baseURL }) => {
    const fixture = await mockWorkbench(page, baseURL)
    try {
      await page.goto(`${PROXY}#/`)
      await readyHome(page)
      await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
      for (const selector of ['.home-primary-cta', '.home-secondary-cta', '.home-motion-control']) {
        const bounds = await page.locator(selector).boundingBox()
        expect(bounds, `${selector} has a touch layout`).not.toBeNull()
        expect(bounds!.x).toBeGreaterThanOrEqual(-1)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(361)
      }
      const wsi = page.locator('.home-pathway[href="#/wsi"]')
      await wsi.scrollIntoViewIfNeeded()
      await expect(wsi.locator('h3')).toBeVisible()
      await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
      await wsi.tap()
      await expect(page.getByRole('tab', { name: 'WSI 任务' })).toHaveAttribute('aria-selected', 'true')
      fixture.assertClean()
    } finally {
      await page.unrouteAll({ behavior: 'wait' })
    }
  })
})
