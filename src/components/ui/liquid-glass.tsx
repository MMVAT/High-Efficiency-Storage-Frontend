/**
 * Edge-map technique adapted from Liqui Design (MIT), Copyright (c) 2026 Fan Li.
 * https://github.com/leefanv/liqui-design
 * See ../../../licenses/liqui-design.txt and THIRD_PARTY.md.
 */
import { useEffect, useId, useRef, useState, type HTMLAttributes } from 'react'
import './liquid-glass.css'

export interface LiquidGlassProps extends HTMLAttributes<HTMLDivElement> {
  tone?: 'light' | 'dark'
  contentClassName?: string
  /** Edge displacement in CSS pixels; zero keeps only the frosted surface. */
  refraction?: number
}

interface LensMap { href: string; width: number; height: number }

const lensMaps = new Map<string, string>()

/** A rounded-rectangle lens. The central field is neutral; only its rim bends. */
function makeLensMap(width: number, height: number, corner: number): string | null {
  const key = `${width}:${height}:${corner}`
  const cached = lensMaps.get(key)
  if (cached) return cached
  // The smooth displacement field needs no device-pixel-resolution map.
  const resolution = Math.min(1, 480 / width, 180 / height)
  const w = Math.max(1, Math.ceil(width * resolution))
  const h = Math.max(1, Math.ceil(height * resolution))
  const radius = Math.min(corner * resolution, w / 2, h / 2)
  const bezel = Math.max(2, Math.min(15 * resolution, h * .28))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext('2d')
  if (!context) return null
  const pixels = context.createImageData(w, h)
  const halfInnerWidth = w / 2 - radius
  const halfInnerHeight = h / 2 - radius
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + .5 - w / 2
      const py = y + .5 - h / 2
      const qx = Math.abs(px) - halfInnerWidth
      const qy = Math.abs(py) - halfInnerHeight
      const distance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
        + Math.min(Math.max(qx, qy), 0) - radius
      const depth = -distance / bezel
      let nx = 0
      let ny = 0
      if (qx > 0 && qy > 0) {
        const length = Math.hypot(qx, qy) || 1
        nx = Math.sign(px) * qx / length
        ny = Math.sign(py) * qy / length
      } else if (qx > qy) nx = Math.sign(px)
      else ny = Math.sign(py)
      const bend = depth >= 0 && depth < 1 ? (1 - depth) ** 2 : 0
      const index = (y * w + x) * 4
      // Inward sampling avoids backdrop edge-clamping streaks in Chromium.
      pixels.data[index] = Math.round(128 - nx * bend * 126)
      pixels.data[index + 1] = 128
      pixels.data[index + 2] = Math.round(128 - ny * bend * 126)
      pixels.data[index + 3] = 255
    }
  }
  context.putImageData(pixels, 0, 0)
  const href = canvas.toDataURL('image/png')
  if (lensMaps.size >= 48) {
    const oldest = lensMaps.keys().next()
    if (!oldest.done) lensMaps.delete(oldest.value)
  }
  lensMaps.set(key, href)
  return href
}

export function LiquidGlass({
  tone = 'light', contentClassName = '', refraction = 22,
  className = '', children, ...props
}: LiquidGlassProps) {
  const root = useRef<HTMLDivElement>(null)
  const filterId = `liquid-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const [lens, setLens] = useState<LensMap | null>(null)

  useEffect(() => {
    const element = root.current
    if (!element || refraction <= 0) { setLens(null); return }
    // SVG backdrop filters currently render reliably in Chromium. WebKit and
    // Gecko retain the separate CSS frost layer instead of losing all blur.
    const chromium = /Chrome|Chromium|Edg\//.test(navigator.userAgent)
      && !/Firefox|FxiOS|CriOS|EdgiOS/.test(navigator.userAgent)
    if (!chromium || !CSS.supports('backdrop-filter', 'blur(1px)')) return
    const transparency = window.matchMedia('(prefers-reduced-transparency: reduce)')
    let frame = 0
    let previous = ''
    let disposed = false
    const update = () => {
      if (disposed) return
      if (transparency.matches) { previous = ''; setLens(null); return }
      const width = Math.round(element.offsetWidth)
      const height = Math.round(element.offsetHeight)
      if (!width || !height) return
      const computedRadius = getComputedStyle(element).borderTopLeftRadius
      const radius = computedRadius.endsWith('%')
        ? Math.min(width, height) * parseFloat(computedRadius) / 100
        : parseFloat(computedRadius) || 0
      const key = `${width}:${height}:${radius}`
      if (key === previous) return
      previous = key
      const href = makeLensMap(width, height, radius)
      setLens(href ? { href, width, height } : null)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(element)
    transparency.addEventListener('change', schedule)
    schedule()
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      transparency.removeEventListener('change', schedule)
    }
  }, [refraction])

  return (
    <div {...props} ref={root} className={`liquid-glass liquid-glass--${tone} ${className}`}>
      {lens && (
        <svg className="liquid-glass__definitions" aria-hidden="true" width="0" height="0" focusable="false">
          <defs>
            <filter id={filterId} x="0" y="0" width={lens.width} height={lens.height}
              filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
              <feImage href={lens.href} x="0" y="0" width={lens.width} height={lens.height}
                preserveAspectRatio="none" result="lens-map" />
              <feDisplacementMap in="SourceGraphic" in2="lens-map" scale={refraction}
                xChannelSelector="R" yChannelSelector="B" />
            </filter>
          </defs>
        </svg>
      )}
      <span className="liquid-glass__frost" aria-hidden="true" />
      {lens && <span className="liquid-glass__refraction" aria-hidden="true"
        style={{ backdropFilter: `url(#${filterId})` }} />}
      <span className="liquid-glass__finish" aria-hidden="true" />
      <div className={`liquid-glass__content ${contentClassName}`}>{children}</div>
    </div>
  )
}
