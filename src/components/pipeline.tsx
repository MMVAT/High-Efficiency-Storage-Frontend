import { Check, Circle, AlertCircle, Clock3, LoaderCircle } from 'lucide-react'
import { motion } from 'motion/react'
import { duration, taskName, type Task, type Kind } from '../lib/api'
import { useWorkspaceMotion } from './workspace-motion'
import { useI18n } from '../lib/i18n'
import './workspace-flow-motion.css'
export function StatusBadge({task}: {task?: Task}) {
  const { t } = useI18n()
  const statusLabels = { queued: t('排队中', 'Queued'), running: t('处理中', 'Running'), completed: t('已完成', 'Completed'), failed: t('处理失败', 'Failed') }
  const status = task?.status
  const Icon = status === 'completed' ? Check : status === 'failed' ? AlertCircle : status === 'queued' ? Clock3 : status === 'running' ? LoaderCircle : Circle
  return <span className={`task-status ${status || 'idle'}`}><Icon size={12}/>{status ? statusLabels[status] : t('等待输入', 'Awaiting input')}</span>
}
export function Pipeline({kind, task, codecVersion}: {kind: Kind; task?: Task; codecVersion?: number}) {
  const { t } = useI18n()
  const { enabled } = useWorkspaceMotion()
  const version = task ? task.architecture_version ?? 11 : codecVersion
  const sequences = {
    patch: [
      { key: 'input', label: t('校验输入', 'Validate input'), detail: '1024 × 1024 Patch' },
      { key: 'loading', label: t('加载模型', 'Load model'), detail: version ? `V${version} Codec` : 'Codec' },
      { key: 'encoding', label: t('编码压缩', 'Encode'), detail: 'Base + Latent' },
      { key: 'decoding', label: t('图像重建', 'Reconstruct'), detail: t('重建图像', 'Reconstruction') },
      { key: 'analysis', label: t('质量与表征', 'Analyze'), detail: t('质量指标与语义特征', 'Metrics & features') },
    ],
    wsi: [
      { key: 'manifest', label: t('读取清单', 'Read manifest'), detail: t('WSI 清单', 'WSI manifest') },
      { key: 'loading', label: t('加载模型', 'Load model'), detail: version ? `V${version} Codec` : 'Codec' },
      { key: 'reconstructing', label: t('逐批重建', 'Reconstruct'), detail: t('整张切片的 Patch', 'Whole-slide patches') },
      { key: 'exporting', label: t('导出切片', 'Export slide'), detail: t('BigTIFF 与语义特征', 'BigTIFF & features') },
      { key: 'downstream', label: t('下游分析', 'Analyze'), detail: version === 11 ? 'TransMIL / PAM50' : t('切片特征', 'Slide features') },
    ],
  }
  const sequence = sequences[kind]
  // Older Patch snapshots may still report the removed optional SR stage. Map
  // those records to analysis so the visible pipeline never resurrects SR.
  const normalizedStage = task?.stage === 'super_resolution' ? 'analysis' : task?.stage
  const current = normalizedStage === 'completed' ? sequence.length : sequence.findIndex(s => s.key === normalizedStage)
  const caption = task?.status === 'failed'
    ? t(`停在「${sequence[current]?.label || task.stage}」· 已有产物保留`, `Stopped at ${sequence[current]?.label || task.stage} · Existing outputs are retained`)
    : task?.status === 'completed'
    ? t('全部阶段完成 · 图像、指标与文件已就绪', 'All stages completed · Images, metrics and files are ready')
    : task?.status === 'queued'
    ? t('等待计算资源 · 输入图像仍可浏览', 'Waiting for compute · Input images remain available')
    : task
    ? t(`正在${sequence[current]?.label || '处理'} · 产物就绪后自动显示`, `${sequence[current]?.label || 'Processing'} in progress · Outputs appear when ready`)
    : t('提交输入后，查看每一步生成的图像与结果。', 'Submit an input to follow the images and results from every stage.')
  const liveMessage = task ? [
    taskName(task),
    task.status === 'failed' ? t('处理失败', 'Failed') : task.status === 'completed' ? t('已完成', 'Completed') : task.status === 'running' ? t('处理中', 'Running') : t('排队中', 'Queued'),
    sequence[current]?.label || task.stage,
    kind === 'wsi' && task.total ? `${task.processed || 0}/${task.total}` : '',
    task.status === 'failed' && task.error ? task.error : '',
  ].filter(Boolean).join(' · ') : ''
  return <section className="pipeline" aria-label={t('任务执行流程', 'Task execution pipeline')} data-task-state={task?.status || 'idle'}>
    <div className="pipeline-heading"><span className="eyebrow">{t('执行流程', 'EXECUTION PIPELINE')}</span><div className="pipeline-timing"><span>{t('总耗时', 'Elapsed')} <b>{duration(task?.elapsed_seconds)}</b></span><span>{t('当前阶段', 'Stage')} <b>{duration(task?.stage_elapsed_seconds)}</b></span></div></div>
    <ol className="pipeline-steps">{sequence.map((step, i) => {
      const state = i < current ? 'done' : i === current ? (task?.status === 'failed' ? 'failed' : 'active') : 'pending'
      return <li key={step.key} className={`pipeline-step ${state}`} aria-current={state === 'active' ? 'step' : undefined}>
        <span className="step-mark">{state === 'done' ? <motion.span key={`${task?.id}-${state}`} className="step-completion" initial={enabled ? { opacity: 0, scale: .45 } : false} animate={{ opacity: 1, scale: 1 }} transition={enabled ? { type: 'spring', stiffness: 430, damping: 18 } : { duration: 0 }}><Check size={13}/></motion.span> : state === 'failed' ? <AlertCircle size={14}/> : String(i + 1).padStart(2, '0')}</span>
        <span className="step-label"><strong>{step.label}</strong><small>{step.detail}</small></span>
        {state === 'active' && <motion.span className="step-underline" layoutId={enabled ? `step-${kind}` : undefined} transition={{duration: enabled ? .4 : 0, ease: [.22, 1, .36, 1]}}/>}
      </li>
    })}</ol>
    <div className="pipeline-caption"><span>{caption}</span><span>{t('阶段状态 ≠ Patch 处理百分比', 'Stage status ≠ patch progress')}</span></div>
    <div className="sr-only" data-testid="task-status-live" aria-live="polite" aria-atomic="true">{liveMessage}</div>
    {kind === 'wsi' && task && <div className="patch-progress"><div><span>{t('Patch 重建进度', 'Patch reconstruction')}</span><strong>{task.processed || 0} <span>/ {task.total || '—'}</span></strong><span>{task.total ? `${((task.processed || 0) / task.total * 100).toFixed(1)}%` : t('读取清单中', 'Reading manifest')}</span></div><div className="progress-track" role="progressbar" aria-label={t('已重建 Patch', 'Reconstructed patches')} aria-valuenow={task.processed || 0} aria-valuemin={0} aria-valuemax={task.total || 1}><span style={{width: task.total ? `${(task.processed || 0) / task.total * 100}%` : '0%'}}/></div></div>}
  </section>
}
