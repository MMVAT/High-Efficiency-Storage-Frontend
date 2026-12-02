import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Maximize2, ImageOff, Download, RotateCcw, LoaderCircle } from 'lucide-react'
import { artifactUrl, type Task } from '../lib/api'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog'
import { ArtifactViewer } from './artifact-viewer'
import { Button } from './ui/button'
import { useWorkspaceMotion } from './workspace-motion'
import { useI18n } from '../lib/i18n'
import './artifact-strip.css'

type LocalizedText = [zh: string, en: string]
type Item = { key: string; title: LocalizedText; note: LocalizedText }
const badges: Record<string, string> = { original_url: '1024²', base_url: '128²', base_upsampled_url: '1024²', latent_url: 'Latent', reconstruction_url: 'Recon', feature_url: 'Feat' }
const patchItems: Item[] = [
  { key: 'original_url', title: ['原始图像', 'Original'], note: ['输入 · 1024 × 1024', 'Input · 1024 × 1024'] },
  { key: 'base_url', title: ['已存储 Base', 'Stored Base'], note: ['实际保存 · 128 × 128', 'Stored image · 128 × 128'] },
  { key: 'base_upsampled_url', title: ['放大 Base', 'Upscaled Base'], note: ['放大预览 · 1024 × 1024', 'Upscaled preview · 1024 × 1024'] },
  { key: 'latent_url', title: ['量化 Latent', 'Quantized Latent'], note: ['数值可视化 · 非空间图', 'Values · Not a spatial map'] },
  { key: 'reconstruction_url', title: ['重建图像', 'Reconstruction'], note: ['Base + Latent 解码', 'Decoded from Base + Latent'] },
  { key: 'feature_url', title: ['语义特征', 'Semantic Feature'], note: ['特征数值 · 非注意力图', 'Feature values · Not attention'] },
]
const wsiItems: Item[] = [
  { key: 'original_url', title: ['原始 Patch', 'Original Patch'], note: ['同一坐标 · 原始图像', 'Same location · Original image'] },
  { key: 'base_url', title: ['放大 Base', 'Upscaled Base'], note: ['同一坐标 · 128² Base 放大', 'Same location · Upscaled 128² Base'] },
  { key: 'reconstruction_url', title: ['重建图像', 'Reconstruction'], note: ['同一坐标 · Base + Latent 解码', 'Same location · Decoded Base + Latent'] },
]

type Props = {
  task?: Task; kind: 'patch' | 'wsi'; loading?: boolean; error?: string; notice?: string
  reconstructionPending?: boolean; onReset?: () => void; onRetry?: () => void
}

export function ArtifactStrip({ task, kind, loading, error, notice, reconstructionPending, onReset, onRetry }: Props) {
  const { t } = useI18n()
  const [selected, setSelected] = useState<Item>()
  const [expanded, setExpanded] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { enabled } = useWorkspaceMotion()
  const items: Item[] = (kind === 'patch' ? patchItems : wsiItems).map(item => task?.protection?.status === 'protected' && kind === 'patch' && item.key === 'base_url' ? {...item, title: ['Base 预览', 'Base preview'], note: ['解锁预览 · 128 × 128', 'Unlocked preview · 128 × 128']} : task?.protection?.feature_source === 'moe_precompact' && item.key === 'feature_url' ? {...item, note: ['独立 MoE 特征 · 数值分布', 'Independent MoE features · Values']} : item)
  const sample = kind === 'wsi' ? task?.sample : undefined
  const representative = sample?.selection === 'representative'
  const manual = sample?.selection === 'manual'
  const ratio = sample?.tissue_ratio
  const context = sample ? `#${sample.index} · x=${sample.x}, y=${sample.y}` : t('点击图像放大', 'Click an image to enlarge')
  const selectedTitle = selected ? t(...selected.title) : undefined
  const selectedNote = selected ? t(...selected.note) : undefined
  const selectedUrl = selected ? artifactUrl(task, selected.key) : undefined
  const originalUrl = artifactUrl(task, 'original_url')
  const reconstructionUrl = artifactUrl(task, 'reconstruction_url')
  const numeric = selected?.key === 'latent_url' || selected?.key === 'feature_url'
  const base = selected?.key === 'base_url' || selected?.key === 'base_upsampled_url'
  const enhanceSelected = kind === 'patch' && (selected?.key === 'original_url' || selected?.key === 'reconstruction_url')
  return <section className="artifact-section av-artifacts" aria-busy={loading || undefined}>
    <div className="section-heading">
      <div><span className="eyebrow">{kind === 'patch' ? t('编码产物', 'ENCODING ARTIFACTS') : t('Patch 细节对比', 'PATCH DETAIL COMPARISON')}</span><h3>{kind === 'patch' ? t('沿流程查看每一份产物', 'Explore each output along the pipeline') : manual ? t('选中区域的 Patch', 'Selected region Patch') : representative ? t('代表性 Patch 对比', 'Representative Patch comparison') : t('Patch 细节对比', 'Patch detail comparison')}</h3></div>
      <span className="artifact-context">{context}</span>
      {onReset && <Button className="artifact-reset" variant="outline" size="sm" onClick={onReset}><RotateCcw size={12} />{t('恢复代表性 Patch', 'Restore representative Patch')}</Button>}
    </div>
    {kind === 'wsi' && <p className="artifact-sample-note">
      {manual ? t('对应大图选框内的 Patch。', 'The Patch corresponds to the selected region above. ') : representative ? t('从已完成的 Patch 中优先选择完整、组织丰富的区域。', 'A complete, tissue-rich region is preferred from completed Patches. ') : sample ? t('此历史任务展示最后完成的 Patch，可能包含背景或边缘。', 'This earlier task shows the last completed Patch, which may include background or edges. ') : t('处理后显示同一位置的原图、Base 和重建图。', 'After processing, the original, Base and reconstruction from the same location appear here.')}
      {sample && t('三张图对应同一位置，可点击放大查看细节。', 'All three images show the same location. Click to inspect details.')}
      {typeof ratio === 'number' && Number.isFinite(ratio) && <span>{sample?.tissue_ratio_source === 'clam_tissue_ratio' ? t('CLAM 组织比例', 'CLAM tissue fraction') : sample?.tissue_ratio_source === 'tissue_ratio' ? t('清单组织比例', 'Manifest tissue fraction') : t('估计组织比例', 'Estimated tissue fraction')} {(ratio * 100).toFixed(1)}%{sample?.valid_width && sample?.valid_height ? t(` · 有效区域 ${sample.valid_width} × ${sample.valid_height}`, ` · Valid region ${sample.valid_width} × ${sample.valid_height}`) : ''}</span>}
    </p>}
    {(loading || notice) && <div className="artifact-selection-status" role="status">{loading && <LoaderCircle size={13} className={enabled ? 'animate-spin' : ''} />}{loading ? t('正在读取所选区域的图像…', 'Loading images for the selected region…') : notice}</div>}
    {error && <div className="artifact-selection-error" role="alert"><span>{error}</span>{onRetry && <Button variant="outline" size="sm" onClick={onRetry}>{t('重试区域读取', 'Retry region loading')}</Button>}</div>}
    <div className={`artifact-strip ${kind}`}>{items.map((item, index) => {
      const url = artifactUrl(task, item.key)
      const itemTitle = t(...item.title)
      const placeholder = loading ? t('正在读取', 'Loading') : error ? t('读取失败', 'Load failed') : reconstructionPending && item.key === 'reconstruction_url' ? t('重建图尚不可用', 'Reconstruction unavailable') : task?.status === 'failed' ? t('未生成', 'Not generated') : t('等待生成', 'Waiting')
      return <motion.div className="artifact-tile" key={`${task?.id || 'empty'}-${item.key}`} data-ready={Boolean(url)} initial={enabled ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: enabled ? .36 : 0, delay: enabled ? index * .045 : 0 }}>
        <button type="button" disabled={!url} onClick={event => { triggerRef.current = event.currentTarget; setSelected(item) }} aria-label={t(`放大 ${itemTitle}`, `Enlarge ${itemTitle}`)}>
          {url ? <motion.img key={manual ? `${sample?.x}:${sample?.y}` : 'ready'} initial={enabled ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: enabled ? .28 : 0, delay: enabled ? index * .035 : 0 }} src={url} alt={itemTitle} /> : <div className="artifact-placeholder"><ImageOff size={18} strokeWidth={1} /><span>{placeholder}</span></div>}
          {url && <span aria-hidden="true" className="artifact-kind-badge">{item.key === 'feature_url' && task?.architecture_version === 20 ? 'CLS' : kind === 'wsi' && item.key === 'original_url' ? 'Patch' : kind === 'wsi' && item.key === 'base_url' ? 'Base' : badges[item.key]}</span>}
          {url && <span className="enlarge-icon"><Maximize2 size={12} /></span>}
        </button><strong>{itemTitle}</strong><small>{t(...item.note)}</small>
      </motion.div>
    })}</div>
    <Dialog open={!!selected} onOpenChange={open => { if (!open) { setSelected(undefined); setExpanded(false) } }}><DialogContent
      className={`artifact-dialog av-artifact-dialog${numeric ? ' is-numeric' : ''}${expanded ? ' is-expanded' : ''}`}
      onEscapeKeyDown={event => { if (expanded) { event.preventDefault(); setExpanded(false) } }}
      onCloseAutoFocus={event => {
        const trigger = triggerRef.current
        if (trigger?.isConnected && !trigger.disabled) {
          event.preventDefault()
          trigger.focus({ preventScroll: true })
        }
      }}
    >
      <div className="av-dialog-heading">
        <DialogTitle>{selectedTitle}</DialogTitle>
        <DialogDescription>{selectedNote}{sample ? ` · ${context}` : ''}{numeric ? t('。按张量顺序排列并归一化，仅展示数值分布。', '. Arranged in tensor order and normalized to show numerical values only.') : ''}</DialogDescription>
      </div>
      <ArtifactViewer
        original={numeric ? undefined : originalUrl}
        reconstruction={numeric ? undefined : reconstructionUrl}
        patchTaskId={kind === 'patch' ? task?.id : undefined}
        enableSuperResolution={enhanceSelected}
        detail={selected && selectedUrl && (numeric || base) ? { source: selectedUrl, label: t(...selected.title) } : undefined}
        initialMode={numeric || base ? 'detail' : selected?.key === 'reconstruction_url' ? 'reconstruction' : 'original'}
        singleImage={numeric}
        compact
        fullscreen={expanded}
        onFullscreenChange={setExpanded}
        title={selectedTitle}
        resetKey={`${task?.id}-${selected?.key}-${originalUrl || ''}-${reconstructionUrl || ''}`}
      />
      <div className="av-dialog-actions">
        <span className="av-dialog-hint">{numeric ? t('数值可视化 · 不对应组织空间位置', 'Numerical values · Not tissue coordinates') : originalUrl && reconstructionUrl ? t('原图与重建来自同一区域 · 可切换对比', 'Original and reconstruction share a region · Switch to compare') : t('部分图像尚不可用 · 已生成产物可继续浏览', 'Some images are not ready · Available outputs remain viewable')}</span>
        {selected && selectedUrl && <Button asChild variant="outline" className="av-dialog-download"><a href={selectedUrl} download><Download size={14} />{t(`下载 ${selectedTitle}`, `Download ${selectedTitle}`)}</a></Button>}
      </div>
    </DialogContent></Dialog>
  </section>
}
