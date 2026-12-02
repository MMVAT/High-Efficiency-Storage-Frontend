import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type OpenSeadragon from 'openseadragon'
import { Columns2, LoaderCircle, Maximize, Minimize, MoveHorizontal, RotateCcw, Scan, ZoomIn, ZoomOut } from 'lucide-react'
import { appUrl, request, type Task } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { ArtifactViewer } from './artifact-viewer'
import { LiquidGlass } from './ui/liquid-glass'
import { useWorkspaceMotion } from './workspace-motion'
import './wsi-deepzoom-viewer.css'

type Role = 'original' | 'reconstruction'
type Mode = Role | 'compare'
interface Source {
  available: boolean
  status?: 'preparing' | 'ready' | 'unavailable'
  width?: number
  height?: number
  tile_size?: number
  max_level?: number
  mpp?: number
  url_template?: string
  reason?: string
  kind?: 'wsi' | 'reconstruction' | 'patches'
  progress?: number | { completed: number; total: number; fraction: number }
}
interface Metadata { task_id: string; canvas: { width: number; height: number }; sources: Record<Role, Source> }
interface Layer { key: string; native: boolean; source?: Source; preview?: string }
interface LoadedLayer { key: string; native: boolean; item: OpenSeadragon.TiledImage; source?: Source }
export interface WsiDeepZoomViewerProps {
  task?: Task
  original?: string
  reconstruction?: string
  title: string
  subtitle?: string
  emptyLabel?: string
  onRegionSelect?: (point: { x: number; y: number }) => void
  selectedRegion?: { x: number; y: number; width: number; height: number }
  selectionPending?: boolean
}
const roles: Role[] = ['original', 'reconstruction']
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
function nativeReady(source?: Source) {
  return Boolean(source?.available && source.status !== 'preparing' && source.url_template &&
    Number.isFinite(source.width) && Number.isFinite(source.height) && source.width! > 0 && source.height! > 0)
}
function layerFor(source: Source | undefined, preview: string | undefined): Layer | null {
  if (nativeReady(source)) return { native: true, source, key: `${source!.url_template}:${source!.width}:${source!.height}:${source!.max_level}:${source!.tile_size}` }
  return preview ? { native: false, preview, key: `preview:${preview}` } : null
}

/** One registered image coordinate system, with two independently tiled sources. */
export function WsiDeepZoomViewer({ task, original, reconstruction, title, subtitle, emptyLabel, onRegionSelect, selectedRegion, selectionPending = false }: WsiDeepZoomViewerProps) {
  const { t } = useI18n()
  const { enabled: motionEnabled } = useWorkspaceMotion()
  const [metadata, setMetadata] = useState<{ id?: string; value?: Metadata; pending: boolean }>({ pending: false })
  const [retry, setRetry] = useState(0)
  // undefined until the import resolves, null when the renderer could not be downloaded.
  const [tileRenderer, setTileRenderer] = useState<typeof OpenSeadragon | null>()
  const [mode, setMode] = useState<Mode>('compare')
  const [split, setSplit] = useState(50)
  const [expanded, setExpanded] = useState(false)
  const [nativeFullscreen, setNativeFullscreen] = useState(false)
  const [loaded, setLoaded] = useState<Record<Role, boolean>>({ original: false, reconstruction: false })
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState({ zoom: 0, originalZoom: 0, reconstructionZoom: 0, x: .5, y: .5, canZoomIn: true, canZoomOut: true })
  const [portalHost] = useState(() => document.createElement('div'))
  const mountRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const selectionRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<OpenSeadragon.Viewer | null>(null)
  const layersRef = useRef<Partial<Record<Role, LoadedLayer>>>({})
  const generation = useRef(0)
  const initialized = useRef(false)
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragSplit = useRef<number | null>(null)
  const gesture = useRef({ pointers: new Set<number>(), x: 0, y: 0, blocked: false })
  const stateRef = useRef({ mode, split, selectedRegion, onRegionSelect, motionEnabled, aspect: 1 })
  const refreshRef = useRef<() => void>(() => {})
  const statusId = useId()
  const taskId = task?.id
  const terminal = task?.status === 'completed' || task?.status === 'failed'
  const exportUrl = task?.results?.wsi_url
  const data = metadata.id === taskId ? metadata.value : undefined
  const hasNativeSource = Boolean(data && (nativeReady(data.sources.original) || nativeReady(data.sources.reconstruction)))
  const deep = hasNativeSource && Boolean(tileRenderer)
  useEffect(() => {
    if (!hasNativeSource || tileRenderer !== undefined) return
    let active = true
    void import('openseadragon').then(module => {
      if (active) setTileRenderer(() => module.default)
    }).catch(() => {
      if (active) setTileRenderer(null)
    })
    return () => { active = false }
  }, [hasNativeSource, tileRenderer])

  const originalLayer = layerFor(data?.sources.original, original)
  const reconstructionLayer = layerFor(data?.sources.reconstruction, reconstruction)
  const actualMode: Mode = mode === 'compare' && originalLayer && reconstructionLayer ? 'compare'
    : mode === 'original' && originalLayer ? 'original'
    : mode === 'reconstruction' && reconstructionLayer ? 'reconstruction'
    : originalLayer ? 'original' : 'reconstruction'
  const aspect = data ? data.canvas.height / data.canvas.width : 1
  stateRef.current = { mode: actualMode, split, selectedRegion, onRegionSelect, motionEnabled, aspect }
  const isFullscreen = expanded || nativeFullscreen

  // A task's ordinary progress/preview updates do not restart metadata requests.
  useEffect(() => {
    if (!taskId) { setMetadata({ pending: false }); return }
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    setMetadata(previous => ({ id: taskId, value: previous.id === taskId ? previous.value : undefined, pending: true }))
    const load = async () => {
      try {
        const value = await request<Metadata>(`api/wsi/${encodeURIComponent(taskId)}/deepzoom`, { signal: controller.signal })
        if (disposed) return
        if (value.task_id !== taskId || !value.sources || !value.canvas || !(value.canvas.width > 0 && value.canvas.height > 0)) throw new Error('Invalid deep zoom metadata')
        setMetadata({ id: taskId, value, pending: false })
        if (roles.some(role => value.sources[role]?.status === 'preparing')) timer = setTimeout(load, document.hidden ? 10000 : 2500)
      } catch {
        if (!disposed) setMetadata(previous => ({ id: taskId, value: previous.id === taskId ? previous.value : undefined, pending: false }))
      }
    }
    void load()
    return () => { disposed = true; controller.abort(); clearTimeout(timer) }
  }, [taskId, exportUrl, terminal, retry])

  useEffect(() => { setMode('compare'); setSplit(50); setExpanded(false); setFailed(false) }, [taskId])

  // Moving this stable portal host preserves the OSD canvas and viewport in an
  // IDE iframe that does not allow the browser Fullscreen API.
  useLayoutEffect(() => {
    if (!deep) return
    const parent = expanded ? document.body : mountRef.current
    parent?.appendChild(portalHost)
    portalHost.className = expanded ? 'wdz-portal is-expanded' : 'wdz-portal'
    return () => { portalHost.remove() }
  }, [deep, expanded, portalHost])

  useEffect(() => {
    const update = () => setNativeFullscreen(document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  useEffect(() => {
    if (!expanded) return
    const overflow = document.body.style.overflow
    const previousFocus = document.activeElement as HTMLElement | null
    document.body.style.overflow = 'hidden'
    rootRef.current?.querySelector<HTMLButtonElement>('.av-fullscreen')?.focus()
    const keydown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setExpanded(false) }
      if (event.key !== 'Tab') return
      const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),[tabindex="0"]') || []).filter(item => item.getClientRects().length > 0)
      const first = items[0], last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', keydown); requestAnimationFrame(() => previousFocus?.isConnected && previousFocus.focus({ preventScroll: true })) }
  }, [expanded])

  useEffect(() => {
    const host = canvasRef.current
    if (!deep || !tileRenderer || !host) return
    const viewer = tileRenderer({ element: host, drawer: 'canvas', showNavigationControl: false, showNavigator: false,
      showSequenceControl: false, showRotationControl: false, showFlipControl: false, tabIndex: -1,
      // Tissue tiles are opaque immediately; the viewport still animates. Tile
      // fading can leave a previously hidden OSD 5 layer with empty coverage.
      animationTime: motionEnabled ? .25 : 0, blendTime: 0, immediateRender: true,
      preserveViewport: true, preserveImageSizeOnResize: true, visibilityRatio: .6, constrainDuringPan: true,
      minZoomImageRatio: .8, maxZoomPixelRatio: 1, imageLoaderLimit: 6, maxImageCacheCount: 120,
      gestureSettingsMouse: { clickToZoom: false, dblClickToZoom: true, scrollToZoom: true, dragToPan: true },
      gestureSettingsTouch: { clickToZoom: false, dblClickToZoom: true, pinchToZoom: true, dragToPan: true, flickEnabled: false },
      gestureSettingsPen: { clickToZoom: false, dblClickToZoom: true, dragToPan: true },
    })
    viewerRef.current = viewer
    layersRef.current = {}
    initialized.current = false
    setLoaded({ original: false, reconstruction: false })
    const cancelClick = () => { if (clickTimer.current) clearTimeout(clickTimer.current); clickTimer.current = null }
    let frame = 0
    let tileFrame = 0
    const readyLayers = new Set<OpenSeadragon.TiledImage>()
    const refresh = () => {
      if (!viewer.viewport || !initialized.current) return
      const { mode: currentMode, split: currentSplit, selectedRegion: region, aspect: ratio } = stateRef.current
      const first = layersRef.current.original?.item
      const second = layersRef.current.reconstruction?.item
      const visibility = (item: OpenSeadragon.TiledImage | undefined, visible: boolean) => {
        if (!item) return
        const wasHidden = item.getOpacity() === 0
        item.setOpacity(visible ? 1 : 0)
        // Opacity alone requests a redraw, but does not refresh the tile list
        // that OSD discarded while this layer was hidden during navigation.
        if (visible && wasHidden) item.update(true)
      }
      visibility(first, currentMode !== 'reconstruction')
      visibility(second, currentMode !== 'original')
      if (first) {
        if (currentMode === 'compare') {
          const point = viewer.viewport.pointFromPixel(new tileRenderer.Point(host.clientWidth * currentSplit / 100, 0), true)
          const edge = clamp(first.viewportToImageCoordinates(point, true).x, 0, first.getContentSize().x)
          first.setClip(new tileRenderer.Rect(0, 0, edge, first.getContentSize().y))
        } else first.setClip(null)
      }
      const visibleLayers = currentMode === 'compare' ? [first, second] : [currentMode === 'original' ? first : second]
      const limits = visibleLayers.filter((item): item is OpenSeadragon.TiledImage => Boolean(item)).map(item => item.imageToViewportZoom(1))
      if (limits.length) {
        const maximum = Math.max(viewer.viewport.getHomeZoom(), ...limits)
        // Public runtime option omitted from the community Viewport declarations.
        ;(viewer.viewport as OpenSeadragon.Viewport & { maxZoomLevel: number }).maxZoomLevel = maximum
        if (currentMode !== 'compare' && viewer.viewport.getZoom(true) > maximum * 1.001) viewer.viewport.zoomTo(maximum, undefined, true)
      }
      const center = viewer.viewport.getCenter(true)
      const zoom = viewer.viewport.getZoom(true)
      const originalZoom = first?.viewportToImageZoom(zoom) || 0
      const reconstructionZoom = second?.viewportToImageZoom(zoom) || 0
      const primary = currentMode === 'reconstruction' ? reconstructionZoom : originalZoom || reconstructionZoom
      setView({ zoom: primary, originalZoom, reconstructionZoom, x: center.x, y: center.y / ratio,
        canZoomIn: zoom < viewer.viewport.getMaxZoom() * .999, canZoomOut: zoom > viewer.viewport.getMinZoom() * 1.001 })
      const overlay = selectionRef.current
      if (overlay && region) {
        const a = viewer.viewport.pixelFromPoint(new tileRenderer.Point(region.x, region.y * ratio), true)
        const b = viewer.viewport.pixelFromPoint(new tileRenderer.Point(region.x + region.width, (region.y + region.height) * ratio), true)
        Object.assign(overlay.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px` })
      }
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(refresh) }
    refreshRef.current = schedule
    viewer.addHandler('viewport-change', schedule)
    viewer.addHandler('resize', schedule)
    viewer.addHandler('animation', schedule)
    viewer.addHandler('canvas-click', event => {
      event.preventDefaultAction = true
      if (!event.quick || gesture.current.blocked || dragSplit.current !== null || !stateRef.current.onRegionSelect) return
      const point = viewer.viewport.pointFromPixel(event.position, true)
      const normalized = { x: point.x, y: point.y / stateRef.current.aspect }
      if (normalized.x < 0 || normalized.x >= 1 || normalized.y < 0 || normalized.y >= 1) return
      cancelClick()
      // Delay a single selection until the double-click zoom window has closed.
      clickTimer.current = setTimeout(() => { clickTimer.current = null; stateRef.current.onRegionSelect?.(normalized) }, 320)
    })
    viewer.addHandler('canvas-double-click', cancelClick)
    viewer.addHandler('canvas-drag', () => { gesture.current.blocked = true; cancelClick() })
    viewer.addHandler('canvas-pinch', cancelClick)
    viewer.addHandler('canvas-scroll', cancelClick)
    viewer.addHandler('canvas-key', event => { event.preventDefaultAction = true })
    viewer.addHandler('tile-loaded', event => {
      readyLayers.add(event.tiledImage)
      if (tileFrame) return
      // tile-loaded precedes OSD's completion callback. Refresh coverage on the
      // next frame, after decoded tiles enter the cache, without moving the view.
      tileFrame = requestAnimationFrame(() => {
        tileFrame = 0
        for (const item of readyLayers) if (viewer.world.getIndexOfItem(item) >= 0 && item.getOpacity() > 0) item.update(true)
        readyLayers.clear()
        viewer.forceRedraw()
      })
    })
    viewer.addHandler('tile-load-failed', () => setFailed(true))
    const observer = new ResizeObserver(schedule)
    observer.observe(host)
    return () => {
      cancelClick(); cancelAnimationFrame(frame); cancelAnimationFrame(tileFrame); readyLayers.clear(); observer.disconnect(); generation.current++
      refreshRef.current = () => {}; viewerRef.current = null; layersRef.current = {}; viewer.destroy()
    }
    // The viewer belongs to the task. Progress, language and source upgrades only update its layers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deep, taskId, tileRenderer])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !deep || !tileRenderer) return
    const currentGeneration = ++generation.current
    let disposed = false
    const sourceLayers = { original: originalLayer, reconstruction: reconstructionLayer }
    for (const role of roles) {
      const layer = sourceLayers[role]
      const existing = layersRef.current[role]
      if (!layer) {
        if (existing) { viewer.world.removeItem(existing.item); delete layersRef.current[role]; setLoaded(previous => ({ ...previous, [role]: false })) }
        continue
      }
      const key = `${layer.key}:${retry}`
      if (existing?.key === key) continue
      const source = layer.source
      const tileSource = layer.native && source ? new tileRenderer.TileSource({
        width: source.width, height: source.height, tileSize: source.tile_size || 256, tileOverlap: 0,
        minLevel: 0, maxLevel: source.max_level ?? Math.ceil(Math.log2(Math.max(source.width!, source.height!))),
        getTileUrl: (level, x, y) => appUrl(source.url_template!.replace('{level}', String(level)).replace('{x}', String(x)).replace('{y}', String(y))),
      }) : { type: 'image', url: layer.preview!, buildPyramid: false }
      viewer.addTiledImage({ tileSource, x: 0, y: 0, width: 1, opacity: 0,
        success: event => {
          const item = (event as unknown as { item: OpenSeadragon.TiledImage }).item
          if (disposed || generation.current !== currentGeneration) { viewer.world.removeItem(item); return }
          const previous = layersRef.current[role]
          layersRef.current[role] = { key, native: layer.native, source, item }
          if (previous) viewer.world.removeItem(previous.item)
          // Reconstruction is the base layer; the clipped original is above it.
          if (layersRef.current.reconstruction) viewer.world.setItemIndex(layersRef.current.reconstruction.item, 0)
          if (layersRef.current.original) viewer.world.setItemIndex(layersRef.current.original.item, viewer.world.getItemCount() - 1)
          if (!initialized.current) { initialized.current = true; viewer.viewport.goHome(true) }
          setLoaded(value => ({ ...value, [role]: true })); setFailed(false); refreshRef.current()
        },
        error: () => { if (!disposed) setFailed(true) },
      })
    }
    return () => { disposed = true }
    // Stable signatures prevent reloading native layers during task polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deep, taskId, tileRenderer, originalLayer?.key, reconstructionLayer?.key, retry])

  useEffect(() => {
    const viewer = viewerRef.current
    if (viewer) {
      const viewport = viewer.viewport as OpenSeadragon.Viewport & { zoomSpring?: OpenSeadragon.Spring; centerSpringX?: OpenSeadragon.Spring; centerSpringY?: OpenSeadragon.Spring }
      for (const spring of [viewport.zoomSpring, viewport.centerSpringX, viewport.centerSpringY]) if (spring) spring.animationTime = motionEnabled ? .25 : 0
    }
    refreshRef.current()
  }, [actualMode, split, selectedRegion, motionEnabled])

  const changeZoom = (factor: number) => {
    const viewer = viewerRef.current
    if (!viewer || !initialized.current) return
    viewer.viewport.zoomTo(clamp(viewer.viewport.getZoom() * factor, viewer.viewport.getMinZoom(), viewer.viewport.getMaxZoom()), undefined, !motionEnabled)
    viewer.viewport.applyConstraints(!motionEnabled)
  }
  const home = () => viewerRef.current?.viewport.goHome(!motionEnabled)
  const selectCenter = () => {
    const viewer = viewerRef.current
    if (!viewer || !initialized.current || !onRegionSelect) return
    const point = viewer.viewport.getCenter(true)
    const normalized = { x: point.x, y: point.y / aspect }
    if (normalized.x >= 0 && normalized.x < 1 && normalized.y >= 0 && normalized.y < 1) onRegionSelect(normalized)
  }
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement) return
    const viewer = viewerRef.current
    if (!viewer || !tileRenderer) return
    if (['+', '=', '-', '0', 'Home', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) { event.preventDefault(); event.stopPropagation() }
    if (event.key === '+' || event.key === '=') changeZoom(1.5)
    else if (event.key === '-') changeZoom(1 / 1.5)
    else if (event.key === '0' || event.key === 'Home') home()
    else if (event.key === 'Enter') selectCenter()
    else if (event.key.startsWith('Arrow')) {
      const delta = viewer.viewport.deltaPointsFromPixels(new tileRenderer.Point(event.key === 'ArrowLeft' ? -60 : event.key === 'ArrowRight' ? 60 : 0, event.key === 'ArrowUp' ? -60 : event.key === 'ArrowDown' ? 60 : 0))
      viewer.viewport.panBy(delta, !motionEnabled); viewer.viewport.applyConstraints(!motionEnabled)
    }
  }
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const value = gesture.current
    if (!value.pointers.size) { value.x = event.clientX; value.y = event.clientY; value.blocked = false }
    value.pointers.add(event.pointerId)
    if (value.pointers.size > 1) { value.blocked = true; if (clickTimer.current) clearTimeout(clickTimer.current) }
  }
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current.pointers.size && Math.hypot(event.clientX - gesture.current.x, event.clientY - gesture.current.y) > 5) gesture.current.blocked = true
  }
  const moveSplit = (clientX: number) => {
    const bounds = stageRef.current?.getBoundingClientRect()
    if (bounds) setSplit(clamp((clientX - bounds.left) / bounds.width * 100, 0, 100))
  }
  const toggleFullscreen = async () => {
    if (expanded) { setExpanded(false); return }
    if (document.fullscreenElement === rootRef.current) { await document.exitFullscreen(); return }
    try { if (!rootRef.current?.requestFullscreen) throw new Error('Unsupported'); await rootRef.current.requestFullscreen() }
    catch { setExpanded(true) }
  }
  const preparing = data?.sources.reconstruction?.status === 'preparing'
  const progress = data?.sources.reconstruction?.progress
  const fraction = typeof progress === 'number' ? progress : progress?.fraction
  const progressLabel = typeof fraction === 'number' && Number.isFinite(fraction)
    ? ` · ${Math.round(clamp(fraction, 0, 1) * 100)}%${typeof progress === 'object' && Number.isFinite(progress.completed) && Number.isFinite(progress.total) ? ` (${progress.completed} / ${progress.total})` : ''}` : ''
  const sourceLabel = (role: Role) => role === 'original' ? t('原始图像', 'Original') : t('重建图像', 'Reconstruction')
  const nativeLabel = (role: Role, layer: Layer | null) => layer?.native ? sourceLabel(role) : t(`${sourceLabel(role)}缩略图`, `${sourceLabel(role)} thumbnail`)
  const percentage = (value: number) => `${(value * 100).toFixed(value < .1 ? 1 : 0)}%`

  if (!deep) return <div className="wdz-fallback">
    <ArtifactViewer original={original} reconstruction={reconstruction} title={title} subtitle={subtitle} emptyLabel={emptyLabel}
      resetKey={taskId} onRegionSelect={onRegionSelect} selectedRegion={selectedRegion} selectionPending={selectionPending} />
    {taskId && <div className="wdz-fallback-note" role="status">
      {hasNativeSource ? tileRenderer === null ? <>
        <span>{t('高清查看器加载失败，仍可浏览缩略图。', 'The high-resolution viewer could not load. Thumbnail previews are available.')}</span>
        <button type="button" onClick={() => window.location.reload()}><RotateCcw size={12} />{t('重新加载页面', 'Reload page')}</button>
      </> : <span>{t('正在加载高清查看器…', 'Loading the high-resolution viewer…')}</span> : <>
        <span>{metadata.pending ? t('正在检查切片的多级分辨率图像…', 'Checking multi-resolution slide images…') : preparing ? t('正在准备高清图像，当前显示缩略预览', 'Preparing high-resolution images; showing thumbnail previews') + progressLabel : t('高清浏览暂不可用，当前显示缩略预览。', 'High-resolution viewing is currently unavailable; showing thumbnail previews.')}</span>
        {!metadata.pending && !preparing && <button type="button" onClick={() => setRetry(value => value + 1)}><RotateCcw size={12} />{t('重试高清浏览', 'Retry deep zoom')}</button>}
      </>}
    </div>}
  </div>

  const content = <div ref={rootRef} className={`artifact-viewer wsi-deepzoom-viewer${expanded ? ' wdz-expanded' : ''}`}
    role={expanded ? 'dialog' : undefined} aria-modal={expanded || undefined} aria-label={expanded ? title : undefined}>
    <header className="av-heading"><div className="av-heading-copy"><div className="av-eyebrow"><span />{t('全切片高分辨率观察', 'WHOLE-SLIDE DEEP ZOOM')}</div><h3 title={title}>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>
      <button type="button" className="av-icon-button av-fullscreen" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? t('退出全屏查看', 'Exit fullscreen') : t('全屏查看', 'View fullscreen')} title={isFullscreen ? t('退出全屏 · Esc', 'Exit fullscreen · Esc') : t('全屏查看', 'View fullscreen')}>{isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}</button>
    </header>
    <div className="av-toolbar"><LiquidGlass className="av-control-glass av-mode-glass" contentClassName="av-mode-switch" refraction={12} role="group" aria-label={t('图像显示模式', 'Image display mode')}>
      <button type="button" disabled={!originalLayer} aria-pressed={actualMode === 'original'} onClick={() => setMode('original')}>{t('原始图像', 'Original')}</button>
      <button type="button" disabled={!reconstructionLayer} aria-pressed={actualMode === 'reconstruction'} onClick={() => setMode('reconstruction')}>{t('重建图像', 'Reconstruction')}</button>
      <button type="button" disabled={!originalLayer || !reconstructionLayer} aria-pressed={actualMode === 'compare'} onClick={() => setMode('compare')}><Columns2 size={13} />{t('对比', 'Compare')}</button>
    </LiquidGlass><LiquidGlass className="av-control-glass av-zoom-glass" contentClassName="av-zoom-tools" refraction={12} role="group" aria-label={t('图像缩放', 'Image zoom')}>
      <button type="button" className="av-icon-button" disabled={!view.canZoomOut || !initialized.current} onClick={() => changeZoom(1 / 1.5)} aria-label={t('缩小图像', 'Zoom out')} title={t('缩小 · −', 'Zoom out · −')}><ZoomOut size={16} /></button>
      <button type="button" className="av-fit-button" onClick={home} aria-label={t('重置为适应画布', 'Reset to fit canvas')} title={t('适应画布 · 0；百分比表示屏幕像素与图像原始像素之比', 'Fit to canvas · 0; percentage is screen pixels per source image pixel')}><Scan size={14} /><span>{percentage(view.zoom)}</span></button>
      <button type="button" className="av-icon-button" disabled={!view.canZoomIn || !initialized.current} onClick={() => changeZoom(1.5)} aria-label={t('放大图像', 'Zoom in')} title={t('放大 · +', 'Zoom in · +')}><ZoomIn size={16} /></button>
    </LiquidGlass></div>
    <div ref={stageRef} className="av-stage wdz-stage" tabIndex={0} data-mode={actualMode}
      data-native-original={Boolean(originalLayer?.native)} data-native-reconstruction={Boolean(reconstructionLayer?.native)} data-zoom-native={view.zoom} data-center-x={view.x} data-center-y={view.y}
      aria-label={t('全切片图像画布。滚轮或双击放大，拖动或方向键平移，0 键适应画布。点击组织区域或按 Enter 选择中心区域。', 'Whole-slide image canvas. Scroll or double-click to zoom, drag or use arrow keys to pan, and press 0 to fit. Click tissue or press Enter to select the center region.')}
      aria-describedby={statusId} onKeyDownCapture={keyboard} onPointerDownCapture={pointerDown} onPointerMoveCapture={pointerMove}
      onPointerUpCapture={event => gesture.current.pointers.delete(event.pointerId)} onPointerCancelCapture={event => { gesture.current.pointers.delete(event.pointerId); gesture.current.blocked = true }}>
      <div ref={canvasRef} className="wdz-canvas" />
      {selectedRegion && <div ref={selectionRef} className={`wdz-selection${selectionPending ? ' is-pending' : ''}`} aria-hidden="true" />}
      <div className="av-image-label av-image-label-left">{actualMode === 'reconstruction' ? nativeLabel('reconstruction', reconstructionLayer) : nativeLabel('original', originalLayer)}</div>
      {actualMode === 'compare' && <><div className="av-image-label av-image-label-right">{nativeLabel('reconstruction', reconstructionLayer)}</div>
        <div className="wdz-divider" style={{ left: `${split}%` }} aria-hidden="true" onPointerDown={event => { event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); dragSplit.current = event.pointerId; gesture.current.blocked = true; if (clickTimer.current) clearTimeout(clickTimer.current); moveSplit(event.clientX) }} onPointerMove={event => { if (dragSplit.current === event.pointerId) { event.stopPropagation(); moveSplit(event.clientX) } }} onPointerUp={event => { event.stopPropagation(); dragSplit.current = null }} onPointerCancel={() => { dragSplit.current = null }} onLostPointerCapture={() => { dragSplit.current = null }}><span><MoveHorizontal size={17} /></span></div>
      </>}
      {(!loaded.original && originalLayer || !loaded.reconstruction && reconstructionLayer) && <div className="av-updating" role="status">{t('正在加载图像图层…', 'Loading image layers…')}</div>}
      {selectionPending && <div className="av-region-status" role="status"><span />{t('正在读取所选区域…', 'Loading selected region…')}</div>}
      {failed && <div className="av-error" role="status"><span>{t('部分图像块载入失败，请重试。', 'Some image tiles could not load. Please retry.')}</span><button type="button" onClick={() => { setFailed(false); setRetry(value => value + 1) }}><RotateCcw size={12} />{t('重试', 'Retry')}</button></div>}
    </div>
    <div className="wdz-source-note" id={statusId} aria-live="polite">
      {preparing && <span className="wdz-preparing">{motionEnabled && <LoaderCircle size={12} className="animate-spin" />}{t('重建图像的多级分辨率预览正在准备', 'Preparing reconstruction at multiple resolutions')}{progressLabel}</span>}
      {actualMode !== 'original' && !reconstructionLayer?.native && reconstructionLayer && <span>{t('当前重建图像为缩略图，尚非原生分辨率。', 'The reconstruction is a thumbnail, not native resolution.')}</span>}
      {actualMode !== 'reconstruction' && !originalLayer?.native && originalLayer && <span>{t('当前原始图像为缩略图，尚非原生分辨率。', 'The original image is a thumbnail, not native resolution.')}</span>}
      {roles.filter(role => actualMode === 'compare' || actualMode === role).map(role => {
        const source = data?.sources[role]
        const native = nativeReady(source)
        const magnification = role === 'original' ? view.originalZoom : view.reconstructionZoom
        return <span key={role}>{sourceLabel(role)}{native && source?.width && source.height ? ` · ${source.width.toLocaleString()} × ${source.height.toLocaleString()} px` : ''}{native && typeof source?.mpp === 'number' && source.mpp > 0 ? ` · ${source.mpp.toLocaleString(undefined, { maximumFractionDigits: 4 })} µm/px` : ''}{magnification ? ` · ${percentage(magnification)}` : ''}{magnification > 1.01 ? t('（像素放大）', ' (pixel enlargement)') : ''}</span>
      })}
    </div>
    <footer className="av-footer"><div className="av-view-note"><span>{t('100% = 图像原始像素', '100% = source image pixels')}</span><span>{t('拖动平移 · 滚轮缩放', 'Drag to pan · Scroll to zoom')}</span></div>
      {actualMode === 'compare' && <label className="av-compare-control"><span>{t('对比分界', 'Compare split')}</span><input type="range" min="0" max="100" value={split} onChange={event => setSplit(Number(event.target.value))} aria-label={t('原始图像显示比例', 'Original image visibility')} aria-valuetext={t(`原始图像 ${Math.round(split)}%，重建图像 ${100 - Math.round(split)}%`, `Original ${Math.round(split)}%, reconstruction ${100 - Math.round(split)}%`)} /><span className="av-split-value">{Math.round(split)}%</span></label>}
    </footer>
  </div>
  return <><div ref={mountRef} className="wdz-mount" />{createPortal(content, portalHost)}</>
}
