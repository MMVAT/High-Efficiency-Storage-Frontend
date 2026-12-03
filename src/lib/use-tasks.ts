import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, request, isActive, type Kind, type ServiceHealth, type Task } from './api'
import { useI18n } from './i18n'
function storedSelection(ownerId?: string): Partial<Record<Kind, string>> { try { return JSON.parse(localStorage.getItem(`histocodec.selection.v3.${ownerId || 'anonymous'}`) || '{}') } catch { return {} } }
function storedHidden(key: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [])
  } catch { return new Set() }
}
export function useTasks(ownerId?: string) {
  const {t}=useI18n()
  const [rawTasks, setRawTasks] = useState<Task[]>([])
  const hiddenKey = `histocodec.hidden.v1.${ownerId || 'anonymous'}`
  const [hiddenIds, setHiddenIds] = useState(() => storedHidden(hiddenKey))
  const hiddenRef = useRef(hiddenIds)
  const deletedIds = useRef(new Set<string>())
  const tasks = useMemo(() => rawTasks.filter(task => !hiddenIds.has(task.id)), [rawTasks, hiddenIds])
  const hiddenCounts = { patch: 0, wsi: 0 }
  for (const task of rawTasks) if (hiddenIds.has(task.id)) hiddenCounts[task.kind]++
  function saveHidden(ids: Set<string>) {
    hiddenRef.current = ids
    setHiddenIds(ids)
    try { localStorage.setItem(hiddenKey, JSON.stringify([...ids])) } catch { /* Storage may be disabled. */ }
  }
  const [selected, setSelected] = useState<Partial<Record<Kind, string>>>(() => storedSelection(ownerId))
  const [connectionFailure, setConnectionFailure] = useState<{scope:'list'|'task'; detail:string} | null>(null)
  const [health, setHealth] = useState<ServiceHealth>()
  const [loading, setLoading] = useState(true)
  const selectedRef = useRef(selected); selectedRef.current = selected
  const upsert = useCallback((incoming: Task[]) => setRawTasks(previous => {
    const map = new Map(previous.map(t => [t.id, t]))
    for (const task of incoming) {
      if (deletedIds.current.has(task.id)) continue
      const old = map.get(task.id)
      if (old && ((old.elapsed_seconds || 0) > (task.elapsed_seconds || 0) && isActive(task))) continue
      map.set(task.id, {...task, artifacts: task.artifacts || {}})
    }
    return [...map.values()].sort((a, b) => (b.created_at || b.updated_at || '').localeCompare(a.created_at || a.updated_at || ''))
  }), [])
  async function removeTask(task: Task): Promise<'deleted' | 'hidden'> {
    let result: 'deleted' | 'hidden' = 'deleted'
    try { await request<unknown>(`api/tasks/${task.id}`, {method: 'DELETE'}) }
    catch (error) {
      if (!(error instanceof ApiError) || ![404, 405, 501].includes(error.status)) throw error
      result = 'hidden'
    }
    const ids = new Set(hiddenRef.current)
    if (result === 'hidden') ids.add(task.id)
    else {
      deletedIds.current.add(task.id)
      setRawTasks(previous => previous.filter(item => item.id !== task.id))
      ids.delete(task.id)
    }
    saveHidden(ids)
    const next = rawTasks.find(item => item.kind === task.kind && !ids.has(item.id) && !deletedIds.current.has(item.id))
    setSelected(prev => prev[task.kind] === task.id ? {...prev, [task.kind]: next?.id} : prev)
    return result
  }
  function restoreHidden(kind: Kind) {
    const ids = new Set(hiddenRef.current)
    const restored = rawTasks.filter(task => task.kind === kind && ids.has(task.id))
    if (!restored.length) ids.clear()
    for (const task of restored) ids.delete(task.id)
    saveHidden(ids)
    if (restored.length) setSelected(prev => prev[kind] ? prev : {...prev, [kind]: restored[0].id})
  }
  const select = useCallback((kind: Kind, id?: string) => setSelected(prev => ({...prev, [kind]: id})), [])
  useEffect(() => { try {ownerId && localStorage.setItem(`histocodec.selection.v3.${ownerId}`, JSON.stringify(selected))} catch {/* Private storage can be disabled. */} }, [selected, ownerId])
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const [list, service] = await Promise.allSettled([ownerId ? request<{tasks:Task[]}>('api/tasks?limit=50', {signal:controller.signal}) : undefined, request<ServiceHealth>('health', {signal:controller.signal})])
        if (controller.signal.aborted) return
        if (list.status === 'fulfilled' && list.value) {
          const {tasks} = list.value
          upsert(tasks)
          setSelected(prev => {
            const next = {...prev}
            for (const kind of ['patch', 'wsi'] as Kind[]) {
              const id = prev[kind]
              if (!(kind in prev) || (id && hiddenRef.current.has(id))) {
                next[kind] = tasks.find(task => task.kind === kind && !hiddenRef.current.has(task.id) && !deletedIds.current.has(task.id))?.id
              }
            }
            return next
          })
        }
        if (service.status === 'fulfilled') setHealth(service.value)
        if (list.status === 'rejected') throw list.reason
        if (service.status === 'rejected') throw service.reason
        setConnectionFailure(null)
      } catch (error) {if (!controller.signal.aborted) setConnectionFailure({scope:'list',detail:error instanceof Error ? error.message : ''})}
      finally {if (!controller.signal.aborted) {setLoading(false); timer = setTimeout(refresh, 6000)}}
    }
    void refresh()
    return () => {controller.abort(); clearTimeout(timer)}
  }, [upsert, ownerId])
  // Keep the selected tasks current even when restoring an older ID outside the first history page.
  useEffect(() => {
    if (!ownerId) return
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const entries = Object.entries(selectedRef.current).filter(([,id]) => id && !hiddenRef.current.has(id) && !deletedIds.current.has(id)) as [Kind,string][]
      const replies = await Promise.allSettled(entries.map(([kind,id]) => request<Task>(`api/${kind}/${id}`, {signal:controller.signal})))
      if (controller.signal.aborted) return
      replies.forEach(reply => { if (reply.status === 'fulfilled') upsert([reply.value]); else setConnectionFailure({scope:'task',detail:reply.reason?.message || ''}) })
      timer = setTimeout(poll, 1500)
    }
    void poll()
    return () => {controller.abort(); clearTimeout(timer)}
  }, [selected.patch, selected.wsi, upsert, ownerId])
  const connectionError = !connectionFailure ? '' : connectionFailure.scope === 'task' ? t('任务状态暂未更新，正在重试。','Task status is temporarily unavailable. Retrying.') : t('连接中断，正在重试。','Connection interrupted. Retrying.')
  return {tasks, hiddenCounts, removeTask, restoreHidden, selected, select, upsert, connectionError, connectionDetail:connectionFailure?.detail, health, loading}
}
