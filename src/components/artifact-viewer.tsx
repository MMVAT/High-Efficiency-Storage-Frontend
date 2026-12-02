import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Columns2, ImageIcon, Maximize, Minimize, MoveHorizontal, RotateCcw, Scan, Sparkles, ZoomIn, ZoomOut } from 'lucide-react'
import { LiquidGlass } from './ui/liquid-glass'
import { useI18n } from '../lib/i18n'
import { appUrl } from '../lib/api'
import './artifact-viewer.css'

export interface ArtifactViewerProps {
  original?: string
  reconstruction?: string
  detail?: { source: string; label: string }
  initialMode?: ViewMode
  singleImage?: boolean
  compact?: boolean
  fullscreen?: boolean
  onFullscreenChange?: (fullscreen: boolean) => void
  title?: string
  subtitle?: string
  emptyLabel?: string
  resetKey?: string
  onRegionSelect?: (point: { x: number; y: number }) => void
  selectedRegion?: { x: number; y: number; width: number; height: number }
  selectionPending?: boolean
  /** Patch-only viewer enhancement. WSI viewers leave this unset. */
  patchTaskId?: string
  enableSuperResolution?: boolean
}

type LoadedImage = { source: string; width: number; height: number }
type ImageState = { key: string; image: LoadedImage | null; requested?: string; error: boolean }
type ViewMode = 'original' | 'reconstruction' | 'compare' | 'detail'
type Viewport = { zoom: number; x: number; y: number }
const INITIAL_VIEWPORT: Viewport = { zoom: 1, x: 0, y: 0 }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** Keep the last successful preview visible until the next version has loaded. */
function useBufferedImage(source: string | undefined, key: string) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<ImageState>({ key, image: null, error: false })
  useEffect(() => {
    let active = true
    setState(previous => ({ key, image: previous.key === key && source ? previous.image : null, requested: source, error: false }))
    if (!source) return () => { active = false }
    const next = new Image()
    next.onload = () => {
      if (active) setState({ key, image: { source, width: next.naturalWidth, height: next.naturalHeight }, requested: source, error: false })
    }
    next.onerror = () => {
      if (active) setState(previous => ({ ...previous, error: true }))
    }
    next.src = source
    return () => { active = false; next.onload = null; next.onerror = null }
  }, [source, key, revision])
  const current = state.key === key && Boolean(source)
  const error = current && state.requested === source && state.error
  return {
    image: current ? state.image : null,
    error,
    loading: Boolean(source && !error && (!current || state.image?.source !== source)),
    retry: () => setRevision(value => value + 1),
  }
}

export function ArtifactViewer({
  original,
  reconstruction,
  detail,
  initialMode = 'compare',
  singleImage = false,
  compact = false,
  fullscreen = false,
  onFullscreenChange,
  title: providedTitle,
  subtitle,
  emptyLabel: providedEmptyLabel,
  resetKey = '',
  onRegionSelect,
  selectedRegion,
  selectionPending = false,
  patchTaskId,
  enableSuperResolution = false,
}: ArtifactViewerProps) {
  const { t } = useI18n()
  const title = providedTitle ?? t('图像观察台', 'Image viewer')
  const emptyLabel = providedEmptyLabel ?? t('图像就绪后即可在此查看。', 'Images appear here as they become available.')
  const modeLabels = { original: t('原始图像', 'Original'), reconstruction: t('重建图像', 'Reconstruction'), compare: t('左右对比', 'Side-by-side comparison') }
  const [srEnabled, setSrEnabled] = useState(enableSuperResolution)
  const [srScale, setSrScale] = useState<'2' | '4'>('2')
  const srRequested = enableSuperResolution && srEnabled && Boolean(patchTaskId)
  const enhancedOriginalSource = srRequested ? appUrl(`api/patch/${patchTaskId}/enhance/original/${srScale}.png`) : undefined
  const enhancedReconstructionSource = srRequested ? appUrl(`api/patch/${patchTaskId}/enhance/reconstruction/${srScale}.png`) : undefined
  const originalImage = useBufferedImage(original, resetKey)
  const reconstructionImage = useBufferedImage(reconstruction, resetKey)
  // Keep the codec image visible while an enhancement request is in flight. If
  // the server cannot produce an enhanced image, its error is surfaced as a
  // small status note and the base image remains available.
  const enhancedOriginalImage = useBufferedImage(enhancedOriginalSource, `${resetKey}:sr-original:${srScale}`)
  const enhancedReconstructionImage = useBufferedImage(enhancedReconstructionSource, `${resetKey}:sr-reconstruction:${srScale}`)
  const detailImage = useBufferedImage(detail?.source, resetKey)
  const [mode, setMode] = useState<ViewMode>(initialMode)
  const [split, setSplit] = useState(50)
  const [splitDragging, setSplitDragging] = useState(false)
  const [presetMoving, setPresetMoving] = useState(false)
  const [viewport, setViewport] = useState<Viewport>(INITIAL_VIEWPORT)
  const [stageSize, setStageSize] = useState({ width: 640, height: 480 })
  const [dragging, setDragging] = useState(false)
  const [nativeFullscreen, setNativeFullscreen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const selectionDescriptionId = useId()
  const dragRef = useRef<{ pointer: number; x: number; y: number; view: Viewport; canSelect: boolean; moved: boolean } | null>(null)
  const splitDragRef = useRef<number | null>(null)

  const displayedOriginal = srRequested && enhancedOriginalImage.image ? enhancedOriginalImage.image : originalImage.image
  const displayedReconstruction = srRequested && enhancedReconstructionImage.image ? enhancedReconstructionImage.image : reconstructionImage.image
  const hasOriginal = Boolean(displayedOriginal)
  const hasReconstruction = Boolean(displayedReconstruction)
  const hasDetail = Boolean(detailImage.image)
  const actualMode: ViewMode = (singleImage || mode === 'detail') && detail?.source ? 'detail'
    : mode === 'compare' && hasOriginal && hasReconstruction
    ? 'compare'
    : mode === 'original' && original ? 'original'
    : mode === 'reconstruction' && reconstruction ? 'reconstruction'
    : hasOriginal ? 'original' : hasReconstruction ? 'reconstruction' : hasDetail ? 'detail' : 'original'
  const modeLabel = actualMode === 'detail' ? detail?.label || title : modeLabels[actualMode]
  const hasImage = actualMode === 'detail' ? hasDetail : actualMode === 'original' ? hasOriginal : actualMode === 'reconstruction' ? hasReconstruction : hasOriginal && hasReconstruction
  const referenceImage = actualMode === 'detail' ? detailImage.image : displayedOriginal ?? displayedReconstruction
  const loading = originalImage.loading || reconstructionImage.loading || detailImage.loading || enhancedOriginalImage.loading || enhancedReconstructionImage.loading
  const enhancementLoading = srRequested && (enhancedOriginalImage.loading || enhancedReconstructionImage.loading)
  const enhancementFailed = srRequested && (enhancedOriginalImage.error || enhancedReconstructionImage.error)
  const failedImages = [originalImage.error && t('原始图像', 'Original image'), reconstructionImage.error && t('重建图像', 'Reconstruction'), detailImage.error && (detail?.label || t('图像', 'Image'))].filter(Boolean)
  const imageWidth = referenceImage?.width ?? 1
  const imageHeight = referenceImage?.height ?? 1
  const canvasPadding = compact ? 12 : 24
  const fit = Math.min(Math.max(1, stageSize.width - canvasPadding * 2) / imageWidth, Math.max(1, stageSize.height - canvasPadding * 2) / imageHeight)
  const fitWidth = imageWidth * fit
  const fitHeight = imageHeight * fit
  const isFullscreen = onFullscreenChange ? fullscreen : expanded || nativeFullscreen

  useEffect(() => {
    setViewport(INITIAL_VIEWPORT)
    setMode(initialMode)
    setSplitDragging(false)
    setPresetMoving(false)
    setSplit(50)
    setDragging(false)
    dragRef.current = null
  }, [resetKey, initialMode])

  useEffect(() => {
    setSrEnabled(enableSuperResolution)
    setSrScale('2')
  }, [enableSuperResolution, patchTaskId])

  useEffect(() => {
    // The rendered extent changes when a model scale is toggled. Fit the new
    // image immediately so the first frame never starts outside the viewport.
    setViewport(INITIAL_VIEWPORT)
  }, [srScale, srEnabled])

  // The standalone fullscreen fallback uses a portal; artifact dialogs expand
  // their own focus scope instead. Measure either layout before the next paint.
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const measure = () => setStageSize({ width: stage.clientWidth, height: stage.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [expanded, fullscreen])

  useEffect(() => {
    const update = () => setNativeFullscreen(document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  // An IDE iframe may forbid the Fullscreen API; an accessible page overlay still works.
  useEffect(() => {
    if (!expanded) return
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    rootRef.current?.querySelector<HTMLButtonElement>('.av-fullscreen')?.focus()
    const keydown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setExpanded(false) }
      if (event.key !== 'Tab') return
      const nodes = rootRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]')
      if (!nodes?.length) return
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => {
      document.body.style.overflow = oldOverflow
      document.removeEventListener('keydown', keydown)
      requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('.av-fullscreen')?.focus())
    }
  }, [expanded])

  const constrain = useCallback((next: Viewport): Viewport => {
    const limitX = Math.max(0, (fitWidth * next.zoom - stageSize.width) / 2 + canvasPadding)
    const limitY = Math.max(0, (fitHeight * next.zoom - stageSize.height) / 2 + canvasPadding)
    return { zoom: next.zoom, x: clamp(next.x, -limitX, limitX), y: clamp(next.y, -limitY, limitY) }
  }, [fitWidth, fitHeight, stageSize.width, stageSize.height, canvasPadding])

  const changeZoom = useCallback((factor: number, focalX = 0, focalY = 0, targetZoom?: number) => {
    setViewport(previous => {
      const zoom = clamp(targetZoom ?? previous.zoom * factor, 0.25, 8)
      const ratio = zoom / previous.zoom
      return constrain({ zoom, x: focalX - (focalX - previous.x) * ratio, y: focalY - (focalY - previous.y) * ratio })
    })
  }, [constrain])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !hasImage) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const bounds = stage.getBoundingClientRect()
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1)
      changeZoom(Math.exp(-clamp(delta, -160, 160) * 0.004), event.clientX - bounds.left - bounds.width / 2, event.clientY - bounds.top - bounds.height / 2)
    }
    stage.addEventListener('wheel', wheel, { passive: false })
    return () => stage.removeEventListener('wheel', wheel)
  }, [hasImage, changeZoom, expanded])

  const imagePointAt = (clientX: number, clientY: number) => {
    // The frame includes the actual pan, zoom and fullscreen layout transforms.
    const bounds = frameRef.current?.getBoundingClientRect()
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null
    const x = (clientX - bounds.left) / bounds.width
    const y = (clientY - bounds.top) / bounds.height
    return x >= 0 && x < 1 && y >= 0 && y < 1 ? { x, y } : null
  }
  const startPan = (event: PointerEvent<HTMLDivElement>) => {
    if (!hasImage || event.button !== 0 || !event.isPrimary || dragRef.current || (event.target as HTMLElement).closest('button, input, .av-divider')) return
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, view: viewport, canSelect: Boolean(onRegionSelect && imagePointAt(event.clientX, event.clientY)), moved: false }
    setDragging(true)
  }
  const pan = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointer !== event.pointerId) return
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 5) drag.moved = true
    setViewport(constrain({ zoom: drag.view.zoom, x: drag.view.x + event.clientX - drag.x, y: drag.view.y + event.clientY - drag.y }))
  }
  const endPan = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointer !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (event.type !== 'pointerup' || !drag.canSelect || drag.moved || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 5) return
    const point = imagePointAt(event.clientX, event.clientY)
    if (point) onRegionSelect?.(point)
  }
  const moveSplit = (clientX: number) => {
    const bounds = stageRef.current?.getBoundingClientRect()
    if (!bounds) return
    const renderedWidth = fitWidth * viewport.zoom
    const imageLeft = bounds.left + bounds.width / 2 + viewport.x - renderedWidth / 2
    setSplit(clamp((clientX - imageLeft) / renderedWidth * 100, 0, 100))
  }
  const endSplitDrag = () => {
    splitDragRef.current = null
    setSplitDragging(false)
  }
  const stageKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !hasImage) return
    if (event.key === '+' || event.key === '=') changeZoom(1.25)
    else if (event.key === '-') changeZoom(0.8)
    else if (event.key === '0' || event.key === 'Home') setViewport(INITIAL_VIEWPORT)
    else if (event.key === 'Enter' && onRegionSelect) {
      const bounds = event.currentTarget.getBoundingClientRect()
      const point = imagePointAt(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
      if (point) onRegionSelect(point)
    }
    else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      setViewport(previous => constrain({ ...previous, x: previous.x + (event.key === 'ArrowLeft' ? 40 : event.key === 'ArrowRight' ? -40 : 0), y: previous.y + (event.key === 'ArrowUp' ? 40 : event.key === 'ArrowDown' ? -40 : 0) }))
    } else return
    event.preventDefault()
  }
  const toggleFullscreen = async () => {
    if (onFullscreenChange) { onFullscreenChange(!fullscreen); return }
    if (expanded) { setExpanded(false); return }
    if (document.fullscreenElement === rootRef.current) { await document.exitFullscreen(); return }
    try {
      if (!rootRef.current?.requestFullscreen) throw new Error('Fullscreen API unavailable')
      await rootRef.current.requestFullscreen()
    } catch { setExpanded(true) }
  }

  const frameStyle = {
    width: fitWidth,
    height: fitHeight,
    transform: `translate(-50%, -50%) translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    '--av-inverse-zoom': 1 / viewport.zoom,
    '--av-split': `${split}%`,
  } as CSSProperties

  const content = (
    <div ref={rootRef} className={`artifact-viewer${expanded ? ' av-expanded' : ''}${compact ? ' av-compact' : ''}${singleImage ? ' av-single-image' : ''}`} role={expanded ? 'dialog' : undefined} aria-modal={expanded || undefined} aria-label={expanded ? title : undefined}>
      {!compact && <header className="av-heading">
        <div className="av-heading-copy">
          <div className="av-eyebrow"><span /> {t('图像观察', 'IMAGE OBSERVATORY')}</div>
          <h3 title={title}>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button className="av-icon-button av-fullscreen" type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? t('退出全屏查看', 'Exit fullscreen') : t('全屏查看', 'View fullscreen')} title={isFullscreen ? t('退出全屏 · Esc', 'Exit fullscreen · Esc') : t('全屏查看', 'View fullscreen')}>
          {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
      </header>}
      <div className="av-toolbar">
        {singleImage ? <span className="av-single-label">{detail?.label || title}</span> : <LiquidGlass className="av-control-glass av-mode-glass" contentClassName="av-mode-switch" refraction={12} role="group" aria-label={t('图像显示模式', 'Image display mode')}>
          <button type="button" disabled={!hasOriginal} aria-pressed={hasImage && actualMode === 'original'} onClick={() => setMode('original')}>{t('原始图像', 'Original')}</button>
          <button type="button" disabled={!hasReconstruction} aria-pressed={hasImage && actualMode === 'reconstruction'} onClick={() => setMode('reconstruction')}>{t('重建图像', 'Reconstruction')}</button>
          <button type="button" disabled={!hasOriginal || !hasReconstruction} aria-pressed={hasImage && actualMode === 'compare'} onClick={() => setMode('compare')}><Columns2 size={13} /> {t('对比', 'Compare')}</button>
          {detail && <button type="button" disabled={!hasDetail} aria-pressed={hasImage && actualMode === 'detail'} onClick={() => setMode('detail')}>{detail.label}</button>}
        </LiquidGlass>}
        {enableSuperResolution && <LiquidGlass className="av-control-glass av-enhancement-glass" refraction={12} role="group" aria-label={t('图像增强', 'Image enhancement')}>
          <label className="av-enhancement-toggle">
            <input type="checkbox" checked={srEnabled} onChange={event => setSrEnabled(event.target.checked)} aria-label={t('启用 AI 增强预览', 'Enable AI enhancement preview')} />
            <Sparkles size={13} aria-hidden="true" />
            <span>{t('增强', 'Enhance')}</span>
          </label>
          <select value={srScale} onChange={event => setSrScale(event.target.value === '4' ? '4' : '2')} disabled={!srEnabled} aria-label={t('超分倍率', 'Super-resolution scale')}>
            <option value="2">SwinIR ×2</option>
            <option value="4">SwinIR ×4</option>
          </select>
        </LiquidGlass>}
        <LiquidGlass className="av-control-glass av-zoom-glass" contentClassName="av-zoom-tools" refraction={12} role="group" aria-label={t('图像缩放', 'Image zoom')}>
          <button type="button" className="av-icon-button" aria-label={t('缩小图像', 'Zoom out')} title={t('缩小 · −', 'Zoom out · −')} disabled={!hasImage || viewport.zoom <= 0.25} onClick={() => changeZoom(0.8)}><ZoomOut size={16} /></button>
          <button type="button" className="av-fit-button" disabled={!hasImage} title={t('适应画布 · 0', 'Fit to canvas · 0')} aria-label={t('重置为适应画布', 'Reset to fit canvas')} onClick={() => setViewport(INITIAL_VIEWPORT)}><Scan size={14} /><span>{Math.round(viewport.zoom * 100)}%</span></button>
          <button type="button" className="av-icon-button" aria-label={t('放大图像', 'Zoom in')} title={t('放大 · +', 'Zoom in · +')} disabled={!hasImage || viewport.zoom >= 8} onClick={() => changeZoom(1.25)}><ZoomIn size={16} /></button>
          {[2, 4].map(zoom => <button key={zoom} type="button" className="av-preset" disabled={!hasImage} aria-pressed={viewport.zoom === zoom} onClick={() => { setPresetMoving(viewport.zoom !== zoom); changeZoom(1, 0, 0, zoom) }}>{zoom}×</button>)}
          {compact && <button className="av-icon-button av-fullscreen" type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? t('退出全屏查看', 'Exit fullscreen') : t('全屏查看', 'View fullscreen')} title={isFullscreen ? t('退出全屏 · Esc', 'Exit fullscreen · Esc') : t('全屏查看', 'View fullscreen')}>{isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}</button>}
        </LiquidGlass>
      </div>
      <div ref={stageRef} className={`av-stage${dragging ? ' av-dragging' : ''}${hasImage ? ' av-has-image' : ''}${onRegionSelect ? ' av-selectable' : ''}`} tabIndex={hasImage ? 0 : -1} aria-label={onRegionSelect ? t('图像画布。点击图像区域查看对应 Patch，Enter 键选择画布中心。拖动或方向键平移，滚轮或加减键缩放，0 键适应画布。', 'Image canvas. Click a region to inspect its Patch, or press Enter to select the canvas center. Drag or use arrow keys to pan, scroll or use plus and minus to zoom, and press 0 to fit.') : t('图像画布。拖动或方向键平移，滚轮或加减键缩放，0 键适应画布。', 'Image canvas. Drag or use arrow keys to pan, scroll or use plus and minus to zoom, and press 0 to fit.')} aria-describedby={onRegionSelect ? selectionDescriptionId : undefined} onPointerDownCapture={event => { if (dragRef.current && dragRef.current.pointer !== event.pointerId) dragRef.current.canSelect = false }} onPointerDown={startPan} onPointerMove={pan} onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={endPan} onKeyDown={stageKeyboard} onDoubleClick={() => setViewport(INITIAL_VIEWPORT)}>
        {hasImage ? (
          <>
            <div ref={frameRef} className={presetMoving ? 'av-frame av-frame--preset' : 'av-frame'} onTransitionEnd={() => setPresetMoving(false)} style={frameStyle}>
              {actualMode === 'detail' && detailImage.image && <img className="av-image" src={detailImage.image.source} alt={t(`${detail?.label || title}预览`, `${detail?.label || title} preview`)} draggable={false} />}
              {(actualMode === 'reconstruction' || actualMode === 'compare') && displayedReconstruction && <img className="av-image" src={displayedReconstruction.source} alt={t('重建图像预览', 'Reconstruction preview')} draggable={false} />}
              {(actualMode === 'original' || actualMode === 'compare') && displayedOriginal && <img className="av-image" style={actualMode === 'compare' ? { clipPath: `inset(0 ${100 - split}% 0 0)` } : undefined} src={displayedOriginal.source} alt={t('原始图像预览', 'Original image preview')} draggable={false} />}
              {onRegionSelect && selectedRegion && <div className={`av-selection${selectionPending ? ' av-selection-pending' : ''}`} aria-hidden="true" style={{ left: `${selectedRegion.x * 100}%`, top: `${selectedRegion.y * 100}%`, width: `${selectedRegion.width * 100}%`, height: `${selectedRegion.height * 100}%` }} />}
              {actualMode === 'compare' && <div className={splitDragging ? 'av-divider av-divider--active' : 'av-divider'} onDoubleClick={event => { event.stopPropagation(); setSplit(50) }} aria-hidden="true" onPointerDown={event => { event.stopPropagation(); event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setSplitDragging(true); splitDragRef.current = event.pointerId; moveSplit(event.clientX) }} onPointerMove={event => { if (splitDragRef.current === event.pointerId) { event.stopPropagation(); moveSplit(event.clientX) } }} onPointerUp={endSplitDrag} onPointerCancel={endSplitDrag} onLostPointerCapture={endSplitDrag}><span><MoveHorizontal size={17} />{splitDragging && <b className="av-divider-value">{Math.round(split)}%</b>}</span></div>}
            </div>
            <div className="av-image-label av-image-label-left">{actualMode === 'compare' ? t('原始图像', 'Original') : modeLabel}</div>
            {actualMode === 'compare' && <div className="av-image-label av-image-label-right">{t('重建图像', 'Reconstruction')}</div>}
          </>
        ) : (
          <div className="av-empty"><div className="av-empty-icon"><ImageIcon size={30} strokeWidth={1.2} /></div><strong>{loading ? t('正在载入图像', 'Loading image') : emptyLabel}</strong><span>{singleImage ? detail?.label || title : t('原始图像、重建结果与比较视图', 'Original images, reconstructions and comparison views')}</span></div>
        )}
        {failedImages.length > 0 && <div className="av-error" role="status"><span>{t(`${failedImages.join('、')}载入失败${hasImage ? '，保留已载入的预览' : ''}`, `Failed to load ${failedImages.join(', ')}${hasImage ? '; keeping the loaded preview' : ''}`)}</span><button type="button" onClick={() => { if (originalImage.error) originalImage.retry(); if (reconstructionImage.error) reconstructionImage.retry(); if (detailImage.error) detailImage.retry() }}><RotateCcw size={12} /> {t('重试', 'Retry')}</button></div>}
        {hasImage && (loading || enhancementLoading) && <div className="av-updating" role="status">{enhancementLoading ? t(`正在生成 SwinIR ×${srScale} 预览`, `Generating SwinIR ×${srScale} preview`) : t('正在更新预览', 'Updating preview')}</div>}
        {hasImage && enhancementFailed && !enhancementLoading && <div className="av-enhancement-note" role="status">{t('AI 增强暂不可用，当前显示原始/重建图像', 'AI enhancement unavailable; showing the original/reconstruction image')}</div>}
        {onRegionSelect && hasImage && (selectedRegion || selectionPending) && <div className="av-region-status" aria-hidden="true"><span />{selectionPending ? t('正在读取所选区域…', 'Loading selected region…') : t('已选区域 · 下方查看 Patch', 'Region selected · View Patch below')}</div>}
      </div>
      {onRegionSelect && <div id={selectionDescriptionId} className="av-screenreader" role="status" aria-live="polite">{selectionPending ? t('正在读取所选区域的 Patch 图像。', 'Loading Patch images for the selected region.') : selectedRegion ? t(`已选择图像区域：左侧 ${Math.round(selectedRegion.x * 100)}%，顶部 ${Math.round(selectedRegion.y * 100)}%。对应 Patch 图像显示在下方。`, `Selected image region: ${Math.round(selectedRegion.x * 100)}% from the left and ${Math.round(selectedRegion.y * 100)}% from the top. The corresponding Patch images appear below.`) : t('点击 Whole-slide 图像中的区域，在下方查看对应 Patch。', 'Click a region in the whole-slide image to view its Patch below.')}</div>}
      <footer className="av-footer">
        <div className="av-view-note"><span>{hasImage ? modeLabel : t('等待图像', 'Waiting for images')}</span>{enableSuperResolution && srEnabled && <span className="av-enhancement-caption">{srRequested ? t(`SwinIR ×${srScale} · 模型推断细节`, `SwinIR ×${srScale} · Model-inferred detail`) : t('提交 Patch 后生成增强预览', 'Submit a Patch to generate the enhanced preview')}</span>}<span>{onRegionSelect ? t('点击区域查看 Patch · 拖动平移', 'Click a region for its Patch · Drag to pan') : t('100% = 适应画布', '100% = fit to canvas')}</span><small className="av-key-cues"><kbd>+ / −</kbd> {t('缩放', 'Zoom')} <kbd>0</kbd> {t('适应', 'Fit')}</small></div>
        {actualMode === 'compare' && hasImage ? <label className="av-compare-control"><span>{t('对比分界', 'Compare split')}</span><input type="range" min="0" max="100" value={split} onChange={event => setSplit(Number(event.target.value))} aria-label={t('原始图像显示比例', 'Original image visibility')} aria-valuetext={t(`原始图像 ${Math.round(split)}%，重建图像 ${100 - Math.round(split)}%`, `Original ${Math.round(split)}%, reconstruction ${100 - Math.round(split)}%`)} /><span className="av-split-value">{Math.round(split)}%</span></label> : <span className="av-interaction-note">{t('拖动平移 · 滚轮缩放', 'Drag to pan · Scroll to zoom')}</span>}
      </footer>
    </div>
  )
  return expanded ? createPortal(content, document.body) : content
}
