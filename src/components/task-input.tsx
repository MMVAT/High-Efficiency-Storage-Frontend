import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { Upload, Play, FileImage, FileSpreadsheet, Plus, Trash2, LoaderCircle } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { LiquidGlass } from './ui/liquid-glass'
import { request, isActive, formatBytes, taskName, duration, type Kind, type Task } from '../lib/api'
import { StatusBadge } from './pipeline'
import { useWorkspaceMotion } from './workspace-motion'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
const MotionButton = motion.create(Button)
type RecoveryRequest = { task: Task; nonce?: number }
export type SubmittedPatchFile = { taskId: string; file: File }

function originalManifest(task: Task): string {
  for (const value of [task.source_manifest, task.manifest]) {
    const path = value?.trim()
    if (!path) continue
    // Account runs store a working copy under runs/<task-id>/input_manifest.csv.
    if (/(?:^|\/)users\/[^/]+\/runs\/[^/]+\/input_manifest\.csv$/.test(path) ||
        path.endsWith('/' + task.id + '/input_manifest.csv')) continue
    return path
  }
  return ''
}
type TaskInputProps = {
  kind: Kind
  downstreamConfigured?: boolean
  onSubmitted: (task: Task) => void
  onPreview: (url?: string, selectDraft?: boolean) => void
  recovery?: RecoveryRequest
  submittedPatch?: RefObject<SubmittedPatchFile | null>
}

export function TaskInput({kind, onSubmitted, onPreview, downstreamConfigured, recovery, submittedPatch}: TaskInputProps) {
  const { t } = useI18n()
  const { enabled } = useWorkspaceMotion()
  const { user } = useAuth()
  const submitController = useRef<AbortController | null>(null)
  useEffect(() => () => submitController.current?.abort(), [])
  const [selection, setSelection] = useState<{file?: File; restored?: boolean}>({})
  const {file} = selection
  const [localUrl, setLocalUrl] = useState<string>()
  const lastSubmission = useRef<SubmittedPatchFile | null>(null)
  const savedPatch = submittedPatch ?? lastSubmission
  const [missingInput, setMissingInput] = useState<'patch'|'wsi'>()
  const recoveryHintId = useId()
  const [manifest, setManifest] = useState(''); const [maxPatches, setMaxPatches] = useState('2048')
  const [submitting, setSubmitting] = useState(false); const [error, setError] = useState(''); const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null); const uploadTarget = useRef<HTMLButtonElement>(null); const manifestInput = useRef<HTMLTextAreaElement>(null)
  const submittingRef = useRef(false)
  const inputErrors: Record<string, string> = {
    '请选择 PNG 或 JPEG 图像。': t('请选择 PNG 或 JPEG 图像。', 'Select a PNG or JPEG image.'),
    '图像不能超过 32 MB。': t('图像不能超过 32 MB。', 'The image must be no larger than 32 MB.'),
    '请先选择图像。': t('请先选择图像。', 'Select an image first.'),
    'Patch 上限须为非负整数。': t('Patch 上限须为非负整数。', 'The patch limit must be a nonnegative integer.'),
    '提交失败，请重试。': t('提交失败，请重试。', 'Submission failed. Please try again.'),
  }
  const errorMessage = error ? inputErrors[error] || t(`提交失败：${error}`, `Submission failed: ${error}`) : ''
  useEffect(() => {
    const url = selection.file ? URL.createObjectURL(selection.file) : undefined
    setLocalUrl(url)
    onPreview(url, !selection.restored)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [selection, onPreview])
  useEffect(() => {
    if (!recovery || recovery.task.kind !== kind) return
    const task = recovery.task
    setError('')
    if (kind === 'wsi') {
      const source = originalManifest(task)
      setManifest(source)
      setMaxPatches(String(task.max_downstream_patches ?? 2048))
      setMissingInput(source ? undefined : 'wsi')
    } else {
      const saved = savedPatch.current
      const source = saved?.taskId === task.id ? saved.file : undefined
      if (fileInput.current) fileInput.current.value = ''
      setSelection({file: source, restored: true})
      setMissingInput(source ? undefined : 'patch')
    }
    const frame = requestAnimationFrame(() => {
      if (kind === 'wsi') manifestInput.current?.focus()
      else uploadTarget.current?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [kind, recovery, savedPatch])
  function pick(value?:File) {if (!value) return; if (!/\.(png|jpe?g)$/i.test(value.name)) {setError('请选择 PNG 或 JPEG 图像。'); return} if(value.size>32*1024*1024){setError('图像不能超过 32 MB。');return} setError('');setMissingInput(undefined);setSelection({file: value})}
  async function submit(event:React.FormEvent) {
    event.preventDefault()
    if (submittingRef.current) return
    submittingRef.current = true
    setError(''); setSubmitting(true)
    const controller = new AbortController(); submitController.current = controller
    try {
      let task:Task
      if (kind === 'patch') {if (!file) throw new Error('请先选择图像。'); const body=new FormData();body.append('patch',file); task=await request<Task>('api/patch',{method:'POST',body,signal:controller.signal})}
      else {const max=Number(maxPatches);if (!Number.isInteger(max) || max<0) throw new Error('Patch 上限须为非负整数。');task=await request<Task>('api/wsi',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({manifest:manifest.trim(),max_downstream_patches:max})})}
      if (!controller.signal.aborted) {
        if (kind === 'patch' && file) savedPatch.current = {taskId: task.id, file}
        onSubmitted(task)
      }
    } catch(e){if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '提交失败，请重试。')} finally {submittingRef.current=false;setSubmitting(false)}
  }
  return <form className="input-form" onSubmit={submit}>
    <div className="panel-heading"><span className="eyebrow">{t('输入来源', 'INPUT SOURCE')}</span><span className="tiny-tag">{kind === 'patch' ? 'PATCH' : t('清单', 'MANIFEST')}</span></div>
    <h2>{kind === 'patch' ? t('从一张切片开始', 'Start with a patch') : t('提交整张切片', 'Submit a whole slide')}</h2>
    {kind === 'patch' ? <>
      <motion.button ref={uploadTarget} type="button" className={`upload-target ${dragging?'dragging':''}`} aria-describedby={missingInput === 'patch' ? recoveryHintId : undefined} animate={{ scale: enabled && dragging ? 1.012 : 1, y: enabled && dragging ? -3 : 0 }} whileHover={enabled ? { y: -2 } : undefined} whileTap={enabled ? { scale: .985 } : undefined} transition={enabled ? { type: 'spring', stiffness: 340, damping: 26 } : { duration: 0 }} onClick={()=>fileInput.current?.click()} onDragOver={e=>{e.preventDefault();setDragging(true)}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))setDragging(false)}} onDrop={e=>{e.preventDefault();setDragging(false);pick(e.dataTransfer.files[0])}}>
        {localUrl ? <motion.img key={localUrl} src={localUrl} alt={t('待提交的病理图像', 'Pathology image ready to submit')} initial={enabled ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: enabled ? .3 : 0 }}/> : <Upload size={23} strokeWidth={1.4}/>}
        <strong>{file ? t('更换输入图像', 'Replace input image') : t('选择或拖入病理图像', 'Choose or drop a pathology image')}</strong><span>PNG / JPEG · 1024 × 1024</span>
      </motion.button><input ref={fileInput} type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" className="sr-only" aria-label={t('上传 Patch 图像', 'Upload a patch image')} onChange={e=>pick(e.target.files?.[0])}/>
      {file && <motion.div key={`${file.name}-${file.size}-${file.lastModified}`} className="file-info" initial={enabled ? { opacity: 0, y: 5 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: enabled ? .25 : 0 }}><FileImage size={15}/><span title={file.name}>{file.name}</span><small>{formatBytes(file.size)}</small></motion.div>}
      {missingInput === 'patch' && <p id={recoveryHintId} className="input-hint">{t(`请重新选择${recovery?.task.filename || '原始图像'}，然后重新提交。`, `Select ${recovery?.task.filename || 'the original image'} again, then submit the task.`)}</p>}
      <p className="input-hint">{t('上传病理图块，比较重建细节并查看语义特征。', 'Upload a tissue patch to compare reconstruction detail and inspect its features.')}</p>
    </> : <>
      <label className="field-label" htmlFor="manifest">{t('服务器清单路径', 'Server manifest path')}</label><textarea ref={manifestInput} id="manifest" required aria-describedby={missingInput === 'wsi' ? recoveryHintId : undefined} value={manifest} onChange={e=>{setManifest(e.target.value);if(e.target.value.trim())setMissingInput(undefined)}} placeholder="/path/to/slide_manifest.csv" spellCheck={false} rows={4}/>
      {missingInput === 'wsi' && <p id={recoveryHintId} className="input-hint">{t('请输入原始清单路径，然后重新提交。', 'Enter the original manifest path, then submit the task.')}</p>}
      <p className="input-hint">{t('支持 Patch 文件清单，或包含原始 WSI 路径与坐标的 CSV 清单。', 'Use a patch file list, or a manifest CSV containing the source WSI path and coordinates.')}</p>
      <details className="input-source-roots"><summary>{t('我的可用数据目录', 'My source directories')}</summary>{user?.allowed_roots?.length ? user.allowed_roots.map(root => <code key={root}>{root}</code>) : <p>{t('WSI 数据目录由管理员配置。', 'Ask your administrator to configure WSI source directories.')}</p>}<a href="#/account">{t('账户与数据保护', 'Account & data protection')}</a></details>
      {downstreamConfigured !== false && <><label className="field-label" htmlFor="patch-limit">{t('下游分析 Patch 上限', 'Patch limit for downstream analysis')}</label><Input id="patch-limit" type="number" min="0" step="1" required value={maxPatches} onChange={e=>setMaxPatches(e.target.value)}/><p className="input-hint">{t('均匀采样送入 TransMIL；0 表示全部。重建始终处理整个清单。', 'Patches are sampled evenly for TransMIL; 0 uses all patches. Reconstruction always processes the full manifest.')}</p></>}
    </>}
    {error && <motion.div className="inline-error" role="alert" initial={enabled ? { opacity: 0, y: -4 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: enabled ? .2 : 0 }}>{errorMessage}</motion.div>}
    <LiquidGlass tone="dark" className={`workspace-run-glass ${submitting || (kind==='patch'?!file:!manifest.trim())?'is-disabled':''}`} refraction={10}><MotionButton type="submit" className="run-button" aria-busy={submitting} whileTap={enabled && !submitting ? { scale: .97 } : undefined} transition={{ duration: enabled ? .15 : 0 }} disabled={submitting || (kind==='patch'?!file:!manifest.trim())}>{submitting ? <LoaderCircle size={14} className="submission-spinner"/> : <Play size={14}/>}<span>{submitting?t('正在提交…', 'Submitting…'):kind==='patch'?t('运行 HistoCodec', 'Run HistoCodec'):t('加入 WSI 队列', 'Add to WSI queue')}</span></MotionButton></LiquidGlass>
    <p className="input-footnote">Codec <span>·</span> {t('密钥保护', 'Key protection')}</p>
  </form>
}
export function TaskList({kind,tasks,selected,onSelect,onNew,loading,onRemove,hiddenCount,onRestoreHidden}: {kind:Kind;tasks:Task[];selected?:string;onSelect:(id:string)=>void;onNew:()=>void;loading:boolean;onRemove:(task:Task)=>Promise<'deleted'|'hidden'>;hiddenCount:number;onRestoreHidden:()=>void}) {
  const { t } = useI18n()
  const { enabled } = useWorkspaceMotion()
  const listId = useId()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [confirmingId, setConfirmingId] = useState<string>()
  const [deletingId, setDeletingId] = useState<string>()
  const [feedback, setFeedback] = useState<'deleted' | 'hidden'>()
  const [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement | null>(null)
  function cancel() { setConfirmingId(undefined); trigger.current?.focus() }
  async function remove(task: Task) {
    if (deletingId || isActive(task)) return
    setDeletingId(task.id)
    setError('')
    try { setFeedback(await onRemove(task)); setConfirmingId(undefined) }
    catch (reason) { setError(reason instanceof Error ? reason.message : t('删除失败。', 'Deletion failed.')) }
    finally { setDeletingId(undefined) }
  }
  const list = tasks.filter(task => task.kind === kind)
  const showFilters = list.length >= 5
  const term = query.trim().toLowerCase()
  const visible = showFilters ? list.filter(task =>
    (status === 'all' || (status === 'active' ? ['queued', 'running'].includes(task.status) : task.status === status)) &&
    (taskName(task).toLowerCase().includes(term) || task.id.toLowerCase().includes(term))
  ) : list
  const clearFilters = () => { setQuery(''); setStatus('all') }
  return <section className="task-list"><div className="panel-heading"><h3>{kind==='patch'?t('最近实验', 'Recent experiments'):t('WSI 任务队列', 'WSI task queue')} <span>{list.length}</span></h3><Button variant="ghost" size="icon" aria-label={t('新建任务', 'New task')} title={t('新建任务', 'New task')} onClick={onNew}><Plus size={16}/></Button></div>
    {showFilters && <div className="task-filter-bar">
      <div className="task-filter-search"><input aria-label={t('筛选任务', 'Filter tasks')} placeholder={t('搜索名称或 ID…', 'Search name or ID…')} value={query} onChange={event => setQuery(event.target.value)} />{query && <button type="button" aria-label={t('清除搜索', 'Clear search')} onClick={() => setQuery('')}>×</button>}</div>
      <div className="task-filter-status" role="group" aria-label={t('任务状态', 'Task status')}>{[['all', t('全部', 'All')], ['active', t('进行中', 'Active')], ['completed', t('已完成', 'Done')], ['failed', t('失败', 'Failed')]].map(([value, name]) => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{name}</button>)}</div>
    </div>}
    {showFilters && visible.length === 0 && <p className="list-empty">{t('没有匹配的任务。', 'No matching tasks.')} <button type="button" onClick={clearFilters}>{t('重置筛选', 'Clear filters')}</button></p>}
    <LayoutGroup id={listId}><motion.div className="task-list-items" layoutScroll><AnimatePresence initial={false}>{visible.map(task=>{
      const active = isActive(task)
      return <motion.div key={task.id} className={`task-item-row ${confirmingId === task.id ? 'is-confirming' : ''}`} onKeyDown={event=>{if (event.key === 'Escape' && confirmingId === task.id) {event.stopPropagation(); cancel()}}} layout={enabled ? 'position' : false} initial={enabled ? { opacity: 0, y: 10 } : false} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: enabled ? .12 : 0 } }} transition={{ duration: enabled ? .28 : 0, ease: [.22, 1, .36, 1] }}>
      <button type="button" className={`task-item ${selected === task.id ? 'selected' : ''}`} onClick={()=>onSelect(task.id)} aria-pressed={selected===task.id}>
      {selected===task.id && <motion.span className="task-selection-surface" aria-hidden="true" layoutId={enabled ? `task-selection-${kind}` : undefined} transition={enabled ? { type: 'spring', stiffness: 360, damping: 32 } : { duration: 0 }}/>}
      <span className="task-item-top">{kind==='patch'?<FileImage size={15}/>:<FileSpreadsheet size={15}/>}<strong title={taskName(task)}>{taskName(task)}</strong></span><span className="task-item-bottom"><StatusBadge task={task}/><small>{kind==='wsi'?`${task.processed||0}/${task.total||'—'}`:duration(task.elapsed_seconds)}</small></span>
      </button>
      <button type="button" className="task-delete-button" aria-label={t('删除记录', 'Delete record')} title={active ? t('进行中的任务暂不可删除', 'Active tasks cannot be deleted') : t(`删除 ${taskName(task)}`, `Delete ${taskName(task)}`)} disabled={active || deletingId === task.id} onClick={event=>{trigger.current = event.currentTarget; setConfirmingId(task.id); setFeedback(undefined); setError('')}}><Trash2 size={13}/></button>
      {confirmingId === task.id && <div className="task-delete-confirm"><span>{t('删除此记录？', 'Delete record?')}</span><button type="button" disabled={!!deletingId || active} onClick={()=>void remove(task)}>{t('确认删除', 'Delete')}</button><button type="button" onClick={cancel}>{t('取消', 'Cancel')}</button></div>}
    </motion.div>})}</AnimatePresence></motion.div></LayoutGroup>
    {!list.length && <p className="list-empty">{loading?t('正在读取任务…', 'Loading tasks…'):t('还没有任务。提交输入后，实验记录会保留在这里。', 'No tasks yet. Submit an input to keep experiment records here.')}</p>}
    {feedback && <p className="task-list-feedback" role="status">{feedback === 'deleted' ? t('已删除记录。', 'Record deleted.') : t('已从列表隐藏，可随时恢复。', 'Hidden from list. Restore anytime.')}</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {!!list.length && <p className="list-note">{t('我的最近 50 条任务 · 自动保存', 'My latest 50 tasks · Saved automatically')}</p>}
    {hiddenCount > 0 && <div className="task-hidden-bar"><span>{t(`已隐藏 ${hiddenCount} 条记录`, `${hiddenCount} hidden`)}</span><button type="button" className="task-restore-button" onClick={()=>{onRestoreHidden(); setFeedback(undefined)}}>{t('恢复显示', 'Restore')}</button></div>}
  </section>
}
