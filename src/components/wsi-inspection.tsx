import { useEffect, useState } from 'react'
import { artifactUrl, request, type Task } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { WsiDeepZoomViewer } from './wsi-deepzoom-viewer'
import { ArtifactStrip } from './artifact-strip'

type Point = { x: number; y: number }
type Region = {
  task_id: string
  sample: NonNullable<Task['sample']>
  canvas: { width: number; height: number }
  artifacts: Record<string, string>
  reconstruction_available: boolean
  message?: string
}
type Selection = Point & { taskId: string }
type ResponseState = { selection: Selection; region?: Region; error?: string; errorCode?: 'mismatch' | 'timeout' }

/** Inspection stays local to this browser; task polling never replaces the chosen patch. */
export function WsiInspection({ task }: { task?: Task }) {
  const { t } = useI18n()
  const [selection, setSelection] = useState<Selection>()
  const [response, setResponse] = useState<ResponseState>()
  const [retry, setRetry] = useState(0)
  const canvas = task?.canvas
  const chosen = selection?.taskId === task?.id ? selection : undefined
  const current = response?.selection === chosen ? response : undefined
  const region = current?.region
  const regionError = current?.errorCode === 'mismatch'
    ? t('区域结果与当前任务不一致，请重试。', 'The region belongs to a different task. Please retry.')
    : current?.errorCode === 'timeout'
    ? t('区域读取超时，请重试。', 'Region loading timed out. Please retry.')
    : current?.error
  // The final TIFF is published at export time. Refresh this selection once it
  // becomes available, rather than downloading tiles on every progress poll.
  const wsiUrl = task?.results?.wsi_url
  const terminal = task?.status === 'completed' || task?.status === 'failed'
  useEffect(() => {
    if (!chosen) return
    const controller = new AbortController()
    setResponse(undefined)
    // A first region read may include cold OpenSlide/BigTIFF IO on shared storage.
    // Keep its loading state visible; a later click still aborts this request.
    void request<Region>(`api/wsi/${chosen.taskId}/region?x=${chosen.x}&y=${chosen.y}`, { signal: controller.signal }, 90000)
      .then(value => {
        if (!controller.signal.aborted) {
          if (value.task_id !== chosen.taskId) {
            setResponse({ selection: chosen, errorCode: 'mismatch' })
            return
          }
          setResponse({ selection: chosen, region: value })
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) setResponse(error instanceof Error && error.name !== 'AbortError'
          ? { selection: chosen, error: error.message }
          : { selection: chosen, errorCode: 'timeout' })
      })
    return () => controller.abort()
  }, [chosen, wsiUrl, terminal, retry])

  function selectRegion(point: Point) {
    if (!task || !canvas || canvas.width <= 0 || canvas.height <= 0) return
    setSelection({ taskId: task.id, x: Math.min(canvas.width - 1, Math.floor(point.x * canvas.width)), y: Math.min(canvas.height - 1, Math.floor(point.y * canvas.height)) })
  }
  // The current V11 queue uses 1024px tiles. The response supplies the authoritative
  // extent; this initial extent gives immediate feedback while the tile is read.
  const pendingX = chosen ? Math.floor(chosen.x / 1024) * 1024 : 0
  const pendingY = chosen ? Math.floor(chosen.y / 1024) * 1024 : 0
  const sample = region?.sample ?? (chosen && canvas ? {
    index: Math.floor(pendingY / 1024) * Math.ceil(canvas.width / 1024) + Math.floor(pendingX / 1024) + 1,
    x: pendingX, y: pendingY, selection: 'manual',
    valid_width: Math.min(1024, canvas.width - pendingX), valid_height: Math.min(1024, canvas.height - pendingY),
  } : undefined)
  const selectedRegion = sample && chosen && canvas ? {
    x: sample.x / canvas.width, y: sample.y / canvas.height,
    width: (sample.valid_width ?? 1024) / canvas.width, height: (sample.valid_height ?? 1024) / canvas.height,
  } : undefined
  const pending = Boolean(chosen && !current)
  const inspectionTask = task && chosen ? { ...task, sample, artifacts: region?.artifacts ?? {}, preview_version: undefined } : task
  return <>
    <div className="main-viewer"><WsiDeepZoomViewer
      task={task}
      original={artifactUrl(task, 'original_preview_url')}
      reconstruction={artifactUrl(task, 'preview_url')}
      title={t('全切片预览', 'Whole-slide preview')}
      subtitle={t('点击组织查看对应 Patch · 拖动平移 · 滚轮逐级放大', 'Click tissue to inspect a Patch · Drag to pan · Scroll to zoom into detail')}
      emptyLabel={t('提交或选择 WSI 任务，预览会随处理逐步出现', 'Submit or select a WSI task to see previews as processing progresses')}
      onRegionSelect={canvas ? selectRegion : undefined}
      selectedRegion={selectedRegion}
      selectionPending={pending}
    /></div>
    <ArtifactStrip
      key={`${task?.id || 'empty'}-${chosen ? `${sample?.x}-${sample?.y}` : 'representative'}`}
      task={inspectionTask} kind="wsi" loading={pending} error={regionError}
      notice={region && !region.reconstruction_available ? (terminal ? t('本次任务没有可读取的重建 WSI，当前显示所选位置的原图与 Base。', 'No readable reconstructed WSI is available for this task. Showing the original and Base at the selected location.') : t('原图与 Base 已就绪；整张 WSI 导出后自动补充该位置的重建图。', 'The original and Base are ready. The reconstruction at this location will appear automatically after the WSI is exported.')) : undefined}
      reconstructionPending={Boolean(region && !region.reconstruction_available)}
      onReset={chosen ? () => { setSelection(undefined); setResponse(undefined) } : undefined}
      onRetry={regionError ? () => setRetry(value => value + 1) : undefined}
    />
  </>
}
