import { test, expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PROXY, mockWorkbench } from './workbench-fixture'

type Box = { x: number; y: number; width: number; height: number }
type Route = 'home' | 'patch' | 'wsi' | 'method' | 'spatial'
const routes: Route[] = ['home', 'patch', 'wsi', 'method', 'spatial']
const regionSelectors = ['.site-header', '.site-brand', '.site-nav', '.site-utilities']

async function headerLayout(page: Page, width: number) {
  const boxes: Box[] = []
  for (const selector of regionSelectors) {
    const element = page.locator(selector)
    await expect(element).toBeVisible()
    const box = await element.boundingBox()
    expect(box, `${selector} must have a rendered box`).not.toBeNull()
    expect(box!.x, `${selector} left edge`).toBeGreaterThanOrEqual(-1)
    expect(box!.x + box!.width, `${selector} right edge`).toBeLessThanOrEqual(width + 1)
    boxes.push(box!)
  }
  const [header, ...regions] = boxes
  for (const region of regions) {
    expect(region.y, 'header content must stay inside the header').toBeGreaterThanOrEqual(header.y - 1)
    expect(region.y + region.height).toBeLessThanOrEqual(header.y + header.height + 1)
  }
  for (let a = 0; a < regions.length; a++) {
    for (let b = a + 1; b < regions.length; b++) {
      const first = regions[a], second = regions[b]
      const overlapWidth = Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x)
      const overlapHeight = Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y)
      expect(overlapWidth > 1 && overlapHeight > 1, 'branding, navigation and service links must not overlap').toBe(false)
    }
  }
  return boxes
}

async function readyRoute(page: Page, route: Route) {
  if (route === 'home') {
    await expect(page.locator('.home-page h1')).toBeVisible()
    await expect.poll(() => page.locator('.liquid-wsi-fallback').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 100)).toBe(true)
  }
  else if (route === 'method') await expect(page.getByRole('heading', { name: /让病理图像更轻/ })).toBeVisible()
  else if (route === 'spatial') await expect(page.getByRole('heading', { name: '把蛋白表达放回组织空间。' })).toBeVisible()
  else await expect(page.getByRole('tab', { name: route === 'patch' ? 'Patch 实验' : 'WSI 任务', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.evaluate(() => document.fonts.ready)
}

for (const width of [360, 761, 768, 1440]) {
  test(`shared header remains consistent and navigable across all routes at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const fixture = await mockWorkbench(page, baseURL)
    await page.goto(`${PROXY}#/`)
    let initialLayout: Box[] | undefined
    let initialHeader: Box | undefined
    for (const route of routes) {
      if (route === 'patch') await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '工作台', exact: true }).click()
      else if (route === 'wsi') await page.getByRole('tab', { name: 'WSI 任务', exact: true }).click()
      else if (route === 'method') await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '方法介绍', exact: true }).click()
      else if (route === 'spatial') await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '空间蛋白', exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`${PROXY}#/${route === 'home' ? '' : route}$`))
      await readyRoute(page, route)
      await expect(page.getByRole('banner')).toHaveCount(1)
      const nav = page.getByRole('navigation', { name: '主导航' })
      await expect(nav).toHaveCount(1)
      await expect(nav.getByRole('link')).toHaveText(['首页', '工作台', '方法介绍', '空间蛋白'])
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1)
      await expect(nav.getByRole('link', { name: route === 'home' ? '首页' : route === 'method' ? '方法介绍' : route === 'spatial' ? '空间蛋白' : '工作台', exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('.site-service')).toHaveAttribute('aria-label', '推理就绪')
      await expect(page.locator('.site-github')).toHaveAttribute('target', '_blank')
      await expect(page.locator('.site-github')).toHaveAttribute('href', 'https://github.com/MMVAT/High-Efficiency-Storage-Frontend')
      const layout = await headerLayout(page, width)
      // The homepage owns the language control; the three application routes
      // keep their identical header layout. Header bounds remain shared by all.
      if (!initialHeader) initialHeader = layout[0]
      for (const property of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(layout[0][property] - initialHeader[property]), `header ${property} must remain consistent`).toBeLessThanOrEqual(1)
      await expect(page.locator('.site-language')).toHaveCount(route === 'home' ? 1 : 0)
      if (route !== 'home' && !initialLayout) initialLayout = layout
      else if (route !== 'home' && initialLayout) for (let index = 0; index < layout.length; index++) {
        for (const property of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(layout[index][property] - initialLayout[index][property]), `${regionSelectors[index]} ${property} must not jump on ${route}`).toBeLessThanOrEqual(1)
        }
      }
      await expect.poll(() => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(1)
      if (process.env.HEADER_REVIEW_DIR && [360, 1440].includes(width)) {
        mkdirSync(process.env.HEADER_REVIEW_DIR, { recursive: true })
        if (route === 'home') await expect.poll(() => page.locator('.liquid-wsi-fallback').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 100)).toBe(true)
        await page.screenshot({ path: join(process.env.HEADER_REVIEW_DIR, `${route}-${width}.png`), clip: { x: 0, y: 0, width, height: 1000 }, animations: 'disabled' })
      }
    }
    // The same brand and homepage links remain real entrances after crossing
    // through both workbenches and the independent method page.
    await page.getByRole('link', { name: 'HistoCodec Studio 首页', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${PROXY}#/$`))
    await readyRoute(page, 'home')
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '工作台', exact: true }).click()
    await readyRoute(page, 'patch')
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '首页', exact: true }).click()
    await readyRoute(page, 'home')
    fixture.assertClean()
    // Finish intercepted image fetches before Playwright closes the page.
    await page.unrouteAll({ behavior: 'wait' })
  })
}
