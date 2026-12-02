import { useId, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowDownToLine, ChartNoAxesCombined, ChevronDown, FileJson, Layers3, Sparkles } from 'lucide-react'
import { type Task, appUrl, formatBytes, formatNumber } from '../lib/api'
import { CopyText } from './copy-text'
import { Button } from './ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/tabs'
import { LiquidGlass } from './ui/liquid-glass'
import { useWorkspaceMotion } from './workspace-motion'
import { useI18n } from '../lib/i18n'
import './results-panel.css'

type Data = Record<string, unknown>
const record = (value: unknown): Data => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Data : {}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const nonnegative = (value: unknown): value is number => finite(value) && value >= 0
const label = (value: unknown): string => typeof value === 'string' ? value : ''
const percentWidth = (value: number) => `${Math.max(0, Math.min(100, value))}%`

function Section({ title, eyebrow, children, order = 0 }: { title: string; eyebrow?: string; children: ReactNode; order?: number }) {
  const { enabled } = useWorkspaceMotion()
  const visible = { opacity: 1, y: 0 }
  return <motion.section className="rp-section" initial={enabled ? { opacity: 0, y: 9 } : false}
    animate={enabled ? undefined : visible} whileInView={visible} viewport={{ once: true, amount: .08 }}
    transition={{ duration: enabled ? .4 : 0, delay: enabled ? order * .065 : 0, ease: [.2, .75, .25, 1] }}>
    <div className="rp-section-heading"><h3>{title}</h3>{eyebrow && <span>{eyebrow}</span>}</div>{children}
  </motion.section>
}

// Animate availability, never the scientific value itself. The key remains
// stable through polling updates, so visible numbers do not repeatedly fade.
function MetricValue({ value, digits, taskKey }: { value: unknown; digits: number; taskKey: string }) {
  const { enabled } = useWorkspaceMotion()
  const ready = finite(value)
  return <motion.strong key={`${taskKey}:${ready ? 'ready' : 'pending'}`} initial={enabled && ready ? { opacity: 0, y: 4 } : false}
    animate={{ opacity: 1, y: 0 }} transition={{ duration: enabled ? .32 : 0 }}>{formatNumber(value, digits)}</motion.strong>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rp-empty">{children}</p>
}

function TaskTime({ value, label: timeLabel, language }: { value?: string | null; label: string; language: string }) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return <div className="rp-time-row"><span>{timeLabel}</span>{' '}<time dateTime={value}>{date.toLocaleString(language === 'zh' ? 'zh-CN' : 'en-US')}</time></div>
}

function ReferenceMeter({ value, min, max }: { value: unknown; min: number; max: number }) {
  if (!finite(value)) return null
  return <div className="rp-reference-meter" aria-hidden="true"><i style={{ width: percentWidth(100 * Math.max(.08, (value - min) / (max - min))) }} /></div>
}

function Quality({ metrics, isWsi, taskKey }: { metrics: Data; isWsi: boolean; taskKey: string }) {
  const { t } = useI18n()
  const available = finite(metrics.psnr) || finite(metrics.ssim)
  return <Section title={t('重建质量', 'Reconstruction quality')} eyebrow={t('质量', 'QUALITY')}>
    <div className="rp-quality-grid">
      <div className="rp-metric"><span>PSNR <small>dB</small></span><MetricValue value={metrics.psnr} digits={2} taskKey={taskKey} /><ReferenceMeter value={metrics.psnr} min={20} max={45} /></div>
      <div className="rp-metric"><span>SSIM</span><MetricValue value={metrics.ssim} digits={4} taskKey={taskKey} /><ReferenceMeter value={metrics.ssim} min={.5} max={1} /></div>
    </div>
    {available ? <>
      <div className="rp-secondary-metrics">
        {finite(metrics.tissue_psnr) && <div className="rp-detail-row"><span>{t('组织区域 PSNR', 'Tissue PSNR')}</span><span>{formatNumber(metrics.tissue_psnr, 2)} dB</span></div>}
        {!isWsi && finite(metrics.psnr_gain_over_base_db) && <div className="rp-detail-row"><span>{t('相对 Base 的 PSNR 增益', 'PSNR gain over Base')}</span><span>{metrics.psnr_gain_over_base_db >= 0 ? '+' : ''}{formatNumber(metrics.psnr_gain_over_base_db, 2)} dB</span></div>}
      </div>
      {isWsi && <p className="rp-note">{t('PSNR 汇总有效像素误差；SSIM 按有效像素数加权。', 'PSNR aggregates valid-pixel errors; SSIM is weighted by valid-pixel counts.')}</p>}
    </> : <Empty>{t('重建与质量计算结束后显示实测指标。', 'Measured metrics appear after reconstruction and quality analysis.')}</Empty>}
  </Section>
}

function measureStorage(metrics: Data, isWsi: boolean, protectedTask: boolean) {
  const storage = isWsi ? record(metrics.storage) : metrics
  const source = isWsi ? storage.source_patch_png_bytes : storage.original_image_bytes
  const base = isWsi ? storage.base_png_bytes : storage.base_image_bytes
  const latent = isWsi ? storage.latent_pfc1_bytes : storage.latent_bytes
  const payload = storage.protected_payload_bytes
  const referenceAvailable = nonnegative(base) && nonnegative(latent)
  const available = nonnegative(source) && (protectedTask ? nonnegative(payload) : referenceAvailable)
  const total = available ? protectedTask ? payload as number : (base as number) + (latent as number) : 0
  const scale = available ? Math.max(source, total, 1) : 1
  const saving = available && source > 0 ? (1 - total / source) * 100 : undefined
  const ratio = available && total > 0 && source > 0 ? source / total : undefined
  return { sourceWidth: available ? percentWidth(source / scale * 100) : undefined, storage, source, base, latent, referenceAvailable, available, total, scale, saving, ratio }
}

function Storage({ measurement, isWsi, taskKey, protectedTask }: { measurement: ReturnType<typeof measureStorage>; isWsi: boolean; taskKey: string; protectedTask: boolean }) {
  const { t } = useI18n()
  const { enabled } = useWorkspaceMotion()
  const { sourceWidth, storage, source, base, latent, referenceAvailable, available, total, scale, saving, ratio } = measurement
  return <Section title={t('实际存储', 'Actual storage')} eyebrow={protectedTask ? t('加密存储', 'ENCRYPTED') : 'BASE + LATENT'} order={1}>
    {available ? <>
      {finite(saving) && <motion.div key={taskKey} className="rp-storage-summary" initial={enabled ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: enabled ? .32 : 0 }}><strong>{formatNumber(Math.abs(saving), 1)}<small>%</small></strong><span>{saving >= 0 ? t('存储节省', 'Storage saved') : t('存储增加', 'Storage increased')}</span>{finite(ratio) && <span className="rp-ratio" title={t('压缩倍率', 'Compression ratio')}>{formatNumber(ratio, 1)}×</span>}<small className="rp-size-change">{formatBytes(source)} → {formatBytes(total)}</small></motion.div>}
      <div className="rp-storage-row"><div><span>{isWsi ? t('源 Patch PNG', 'Source patch PNG') : t('原始上传文件', 'Original upload')}</span><strong>{formatBytes(source)}</strong></div><div className="rp-storage-track"><span className="rp-source-bar" style={{ width: sourceWidth }} /></div></div>
      <div className="rp-storage-row"><div><span>{protectedTask ? t('加密数据包', 'Encrypted package') : 'Base + Latent'}</span><strong>{formatBytes(total)}</strong></div><div className="rp-storage-track">{protectedTask ? <span className="rp-latent-bar" style={{ width: percentWidth(total / scale * 100) }}/> : <><span className="rp-base-bar" style={{ width: percentWidth((base as number) / scale * 100) }} /><span className="rp-latent-bar" style={{ width: percentWidth((latent as number) / scale * 100) }} /></>}</div></div>
      {referenceAvailable && <div className="rp-storage-legend"><span><i className="rp-base-dot" />Base <b>{formatBytes(base)}</b></span><span><i className="rp-latent-dot" />Latent <b>{formatBytes(latent)}</b></span></div>}
      {isWsi && nonnegative(storage.reconstruction_bigtiff_bytes) && <div className="rp-detail-row"><span>{t('重建 BigTIFF', 'Reconstructed BigTIFF')}</span><span>{formatBytes(storage.reconstruction_bigtiff_bytes)}</span></div>}
    </> : <Empty>{t('统计实际文件字节数，完成后展示压缩前后对比。', 'Actual file sizes are measured and compared when processing is complete.')}</Empty>}
    <details className="rp-footnote"><summary>{t('口径说明', 'Measurement note')}</summary>
      {referenceAvailable && protectedTask && <p className="rp-note">{t('Base / Latent 字节数仅供编码大小参考。', 'Base and latent sizes describe the encoding, not the encrypted package.')}</p>}
      <p className="rp-note">{protectedTask ? t('加密载荷包含 Base、Latent、独立语义特征及清单，不包含私有预览与导出结果。WSI 以源 Patch PNG 为比较基准。', 'Encrypted payload includes Base, Latent, independent semantic features and manifests; private previews and exported results are excluded. WSI comparisons use source patch PNG files.') : isWsi ? t('对比口径为 Patch PNG 与 Base + Latent，不代表原始 SVS 的压缩率。重建 BigTIFF 单独导出。', 'This compares patch PNG files with Base + Latent, not the original SVS compression ratio. Reconstructed BigTIFF is exported separately.') : t('以实际上传文件为基准；存储载荷为 Base PNG + Latent BIN。重建图与特征文件不计入载荷。', 'The uploaded file is the baseline. The stored payload is Base PNG + Latent BIN; reconstruction and feature files are excluded.')}</p>
    </details>
  </Section>
}

function Feature({ task, metrics }: { task?: Task; metrics: Data }) {
  const { t } = useI18n()
  const feature = record(task?.feature)
  const shape = Array.isArray(feature.shape) && feature.shape.every(nonnegative) ? feature.shape as number[] : []
  const dimension = shape.length > 0 ? shape[shape.length - 1] : undefined
  const router = record(metrics.router)
  const weights = Object.entries(record(router.mean_weights)).filter((entry): entry is [string, number] => nonnegative(entry[1]))
  return <Section title={t('语义表征', 'Semantic representation')} eyebrow={t('表征', 'REPRESENTATION')} order={2}>
    {shape.length ? <>
      <div className="rp-feature-summary"><span className="rp-feature-icon"><Layers3 size={17} /></span><div><strong>{formatNumber(dimension, 0)}<small>{t('维语义特征', 'D semantic features')}</small></strong><span>{shape.join(' × ')} · {label(feature.dtype) || t('数值向量', 'Numeric vector')}</span></div></div>
      <dl className="rp-feature-stats">
        {finite(feature.mean) && <div><dt>{t('均值', 'Mean')}</dt><dd>{formatNumber(feature.mean, 4)}</dd></div>}
        {finite(feature.std) && <div><dt>{t('标准差', 'Standard deviation')}</dt><dd>{formatNumber(feature.std, 4)}</dd></div>}
        {finite(feature.l2_norm) && <div><dt>{t('L2 范数', 'L2 norm')}</dt><dd>{formatNumber(feature.l2_norm, 3)}</dd></div>}
        {task?.architecture_version !== 20 && nonnegative(feature.regions) && <div><dt>{t('池化区域数', 'Pooled regions')}</dt><dd>{formatNumber(feature.regions, 0)}</dd></div>}
      </dl>
      <p className="rp-note">{task?.architecture_version === 20 ? t('共享 CONCH 学生编码器在量化前提取的 CLS 特征。', 'CLS extracted by the shared CONCH student before quantization.') : task?.protection?.feature_source === 'moe_precompact' ? t('压缩前提取并经均值池化的独立 MoE 特征，预览展示数值分布。', 'Independent MoE features extracted before compression and mean pooled. The preview visualizes numeric values.') : t('由量化 Latent 经语义头与均值池化生成。Latent / Feature 预览为数值可视化，不代表空间分布或注意力。', 'Generated from quantized Latent through a semantic head and mean pooling. Latent / Feature previews visualize numeric values, not spatial distributions or attention.')}</p>
    </> : <Empty>{t('语义特征生成后展示维度、分布统计与下载入口。', 'Dimensions, distribution statistics and downloads appear when semantic features are ready.')}</Empty>}
    {weights.length > 0 && <details className="rp-details"><summary>{t('MoE 专家路由', 'MoE expert routing')} <ChevronDown size={14} /></summary><div className="rp-router">
      {weights.map(([name, value]) => <div className="rp-probability" key={name}><div><span title={name}>{name}</span><strong>{formatNumber(value * 100, 1)}%</strong></div><div className="rp-probability-track"><span style={{ width: percentWidth(value * 100) }} /></div></div>)}
      <p className="rp-note">{t('当前 Patch 的平均路由权重，不代表生物学分类概率。', 'Mean routing weights for the current patch; these are not biological class probabilities.')}</p>
    </div></details>}
  </Section>
}

function Downstream({ task, report }: { task?: Task; report: Data }) {
  const { t } = useI18n()
  const downstream = record(task?.downstream || report.downstream)
  const probabilities = Object.entries(record(downstream.probabilities)).filter((entry): entry is [string, number] => finite(entry[1]) && entry[1] >= 0 && entry[1] <= 1)
    .sort((left, right) => right[1] - left[1])
  const prediction = label(downstream.prediction)
  const available = downstream.available === true
  const unavailable = downstream.available === false
  const inProgress = task?.stage === 'downstream' && task.status === 'running'
  const failed = task?.status === 'failed'
  return <Section title={t('切片级下游结果', 'Slide-level results')} eyebrow={task?.architecture_version === 20 ? 'CLS' : 'PAM50'} order={2}>
    {available ? <>
      {prediction && <div className="rp-prediction"><span><Sparkles size={14} />{t('冻结 TransMIL · 预测类别', 'Frozen TransMIL · Predicted class')}</span><strong>{prediction.replace(/^BRCA_/, '')}</strong></div>}
      {probabilities.length > 0 ? <div className="rp-probabilities">{probabilities.map(([name, value]) => <div className={`rp-probability${name === prediction ? ' rp-probability-selected' : ''}`} key={name}><div><span title={name}>{name.replace(/^BRCA_/, '')}</span><strong>{formatNumber(value * 100, 1)}%</strong></div><div className="rp-probability-track"><span style={{ width: percentWidth(value * 100) }} /></div></div>)}</div> : <Empty>{t('本次结果未包含分类概率。', 'This result does not include class probabilities.')}</Empty>}
      {nonnegative(downstream.patches_used) && <div className="rp-detail-row"><span>{t('下游使用 Patch', 'Patches used downstream')}</span><span>{formatNumber(downstream.patches_used, 0)}{nonnegative(downstream.patches_total) ? ` / ${formatNumber(downstream.patches_total, 0)}` : ''}</span></div>}
      {label(downstream.patch_selection) && <p className="rp-note">{downstream.patch_selection === 'evenly_spaced' ? t('从整张切片特征中等间隔选取 Patch。', 'Patches are selected at regular intervals across the whole slide.') : downstream.patch_selection === 'all' ? t('使用本次切片的全部 Patch 特征。', 'All patch features from this slide are used.') : t(`采样方式：${label(downstream.patch_selection)}`, `Sampling: ${label(downstream.patch_selection)}`)}</p>}
      <p className="rp-note">{t('冻结的 PAM50 四分类演示头，未针对本次提交的切片重新训练。仅用于研究展示。', 'A frozen four-class PAM50 demo head, without retraining on this slide. For research demonstration only.')}</p>
    </> : unavailable ? <div className="rp-unavailable"><span>{t('下游结果不可用', 'Downstream results unavailable')}</span><p>{(downstream.reason === 'No matching PAM50 head configured for the V20 CLS features.' ? t('当前模型尚未配置匹配的 PAM50 分类头。', 'No matching PAM50 classifier is configured for this checkpoint.') : label(downstream.reason)) || t('本次未生成可用的分类结果。', 'No usable classification result was generated.')}</p><small>{t('已发布的重建图像与文件仍可浏览、下载。', 'Available reconstruction images and files can still be viewed and downloaded.')}</small></div> : <Empty>{task?.architecture_version === 20 ? t('切片重建完成后可下载 CLS 特征矩阵。', 'The CLS feature matrix is available after reconstruction.') : inProgress ? t('正在运行冻结 TransMIL，下游结果生成后显示分类概率。', 'Frozen TransMIL is running. Class probabilities appear when the results are ready.') : failed ? t('流程未完成，尚无切片级下游结果。', 'The pipeline did not complete; slide-level downstream results are not available.') : t('WSI 重建与特征导出后，运行冻结 TransMIL 并显示分类概率。', 'After WSI reconstruction and feature export, frozen TransMIL runs to produce class probabilities.')}</Empty>}
    {task?.results?.features_url && <div className="rp-feature-ready"><Layers3 size={14} /><span>{t('切片特征矩阵已导出', 'Slide feature matrix exported')}</span></div>}
  </Section>
}

type Download = { name: string; detail: string; url: string; report?: boolean }
function downloadsFor(task: Task | undefined, t: (zh: string, en: string) => string): Download[] {
  if (!task) return []
  if (task.kind === 'wsi') {
    const results = task.results || {}
    return [
      { name: t('重建 WSI', 'Reconstructed WSI'), detail: 'BigTIFF', url: results.wsi_url },
      { name: t('切片特征', 'Slide features'), detail: task.protection?.status === 'protected' ? t('NPY · 明文导出', 'NPY · Decrypted export') : 'NPY', url: results.features_url },
      { name: t('质量与存储报告', 'Quality and storage report'), detail: 'JSON', url: results.report_url, report: true },
      { name: t('下游分析结果', 'Downstream results'), detail: 'JSON', url: results.downstream_url, report: true },
    ].filter((item): item is Download => typeof item.url === 'string' && item.url.length > 0)
  }
  const artifacts = task.artifacts || {}
  const root = task.url_root
  const downloads: Download[] = []
  if (artifacts.reconstruction_url) downloads.push({name: t('重建图像', 'Reconstructed image'), detail: 'PNG', url: artifacts.reconstruction_url})
  if (artifacts.base_url) downloads.push({name: task.protection?.status === 'protected' ? t('Base 预览', 'Base preview') : t('Base 图像', 'Base image'), detail: 'PNG · 128²', url: artifacts.base_url})
  if (artifacts.protected_url) downloads.push({name: t('加密数据包', 'Encrypted package'), detail: 'ZIP', url: artifacts.protected_url})
  if (task.protection?.status !== 'protected' && root && artifacts.latent_url) downloads.push({name: t('量化 Latent', 'Quantized Latent'), detail: 'BIN', url: `${root}/latent.bin`})
  if (root && artifacts.feature_url) downloads.push({name: t('语义特征', 'Semantic features'), detail: task.protection?.status === 'protected' ? t('NPY · 明文导出', 'NPY · Decrypted export') : 'NPY', url: `${root}/feature.npy`})
  if (root && Object.keys(record(task.metrics)).length > 0) downloads.push({name: t('质量与存储报告', 'Quality and storage report'), detail: 'JSON', url: `${root}/metrics.json`, report: true})
  return downloads
}

export function ResultsPanel({ task, serverUrl }: { task?: Task; serverUrl?: string }) {
  const { t, language } = useI18n()
  const { enabled } = useWorkspaceMotion()
  const [tab, setTab] = useState('analysis')
  const tabId = useId()
  const report = record(task?.metrics)
  const isWsi = task?.kind === 'wsi'
  const metrics = isWsi ? record(report.metrics) : report
  const protectedTask = task?.protection?.status === 'protected'
  const measurement = measureStorage(report, isWsi, protectedTask)
  const { saving, ratio } = measurement
  const downloads = downloadsFor(task, t)
  const reportPath = isWsi ? task?.results?.report_url : downloads.find(item => item.report)?.url
  const reportHref = reportPath ? appUrl(reportPath) : undefined
  const reportLink = reportPath && reportHref
    ? (serverUrl ? new URL(reportPath.replace(/^\/+/, ''), serverUrl) : new URL(reportHref, window.location.href)).href
    : undefined
  return <aside className="rp-panel" aria-label={t('分析结果与文件', 'Analysis results and files')}>
    <div className="rp-panel-heading"><span className="rp-panel-icon"><ChartNoAxesCombined size={18} /></span><div><h2>{t('结果与洞察', 'Results & insights')}</h2><p>{t('质量、存储与表征', 'Quality, storage and features')}</p></div>{task?.status === 'completed' && <motion.span className="rp-complete" initial={enabled ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: enabled ? .3 : 0 }}>{t('已完成', 'Completed')}</motion.span>}</div>
    {!task && <div className="rp-intro">{t('选择或提交任务，在这里查看重建质量、存储与分析结果。', 'Select or submit a task to explore reconstruction quality, storage and analysis results.')}</div>}
    {task?.status === 'completed' && (finite(metrics.psnr) || finite(saving)) && <div className="rp-glance">
      {finite(metrics.psnr) && <span>PSNR {formatNumber(metrics.psnr, 2)} dB</span>}
      {finite(saving) && <span>{saving >= 0 ? t('节省', 'Saved') : t('增加', 'Increased')} {Math.abs(saving).toFixed(1)}%</span>}
      {finite(ratio) && <span>{formatNumber(ratio, 1)}×</span>}
    </div>}
    <Tabs value={tab} onValueChange={setTab} className="rp-tabs">
      <LiquidGlass className="rp-tabs-glass" refraction={10}>
        <TabsList aria-label={t('结果面板', 'Results panel')}>{[{ value: 'analysis', label: t('分析', 'Analysis') }, { value: 'files', label: t('文件', 'Files') }, { value: 'details', label: t('详情', 'Details') }].map(item => <TabsTrigger value={item.value} key={item.value}>
          {tab === item.value && <motion.span className="rp-tab-indicator" layoutId={enabled ? `result-tab-${tabId}` : undefined} transition={{ type: 'spring', stiffness: 420, damping: 34 }} aria-hidden="true" />}
          <span className="rp-tab-label">{item.label}</span>{item.value === 'files' && downloads.length > 0 && <span className="rp-file-count">{downloads.length}</span>}
        </TabsTrigger>)}</TabsList>
      </LiquidGlass>
      <TabsContent value="analysis">
    <Quality metrics={metrics} isWsi={isWsi} taskKey={task?.id || 'empty'} />
    <Storage measurement={measurement} isWsi={isWsi} taskKey={task?.id || 'empty'} protectedTask={protectedTask} />
    {isWsi ? <Downstream task={task} report={report} /> : <Feature task={task} metrics={metrics} />}
      </TabsContent><TabsContent value="files">
    <Section title={t('导出文件', 'Export files')} eyebrow={downloads.length ? t(`${downloads.length} 项已就绪`, `${downloads.length} READY`) : t('导出', 'EXPORT')}>
      {downloads.length > 0 ? <div className="rp-downloads">{downloads.map((item, index) => <motion.div key={item.url} className="rp-download-entry" initial={enabled ? { opacity: 0, y: 6 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: enabled ? .32 : 0, delay: enabled ? index * .045 : 0 }}><Button variant="ghost" asChild className="rp-download"><a href={appUrl(item.url)} download><span className="rp-download-icon">{item.report ? <FileJson size={16} /> : <ArrowDownToLine size={16} />}</span><span className="rp-download-label">{item.name}</span><span className="rp-download-format">{item.detail}</span></a></Button></motion.div>)}</div> : <Empty>{t('文件生成后即可下载。', 'Files are available to download when generated.')}</Empty>}
    </Section>
      </TabsContent><TabsContent value="details"><Section title={t('技术详情', 'Technical details')} eyebrow={t('任务快照', 'TASK SNAPSHOT')}>
        {task ? <>
          <div className="rp-identity-row">
            <div><span>{t('任务 ID', 'Task ID')}</span><p className="rp-task-id">{task.id}</p></div>
            <CopyText className="rp-copy" text={task.id} label={t('复制任务 ID', 'Copy task ID')} />
          </div>
          <div className="rp-time-list">
            <TaskTime value={task.created_at} label={t('创建于', 'Created')} language={language} />
            <TaskTime value={task.updated_at} label={t('最近更新', 'Last updated')} language={language} />
          </div>
          {reportLink && <div className="rp-identity-row">
            <div><span>{t('质量与存储报告', 'Quality and storage report')}</span>
              <a className="rp-report-link" href={reportHref} title={reportLink} download>{reportHref}</a>
            </div>
            <CopyText className="rp-copy" text={reportLink} label={t('复制质量与存储报告链接', 'Copy quality and storage report link')} />
          </div>}
          <p className="rp-note">{t('原始任务状态与文件路径；数值均来自当前任务。', 'Raw task status and file paths. All values come from the current task.')}</p>
          <pre className="rp-json">{JSON.stringify(task, null, 2)}</pre>
        </> : <Empty>{t('提交任务后可查看原始状态与产物路径。', 'Submit a task to inspect its raw status and output paths.')}</Empty>}
      </Section></TabsContent></Tabs>
  </aside>
}
