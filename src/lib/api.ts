import { translate, getLanguage } from './i18n'

export type Kind = 'patch' | 'wsi'
export type SpatialProteomicsCapability = {
  module: 'spatial_proteomics'
  status: 'reserved' | 'available'
  available: boolean
  inference_ready: boolean
  model: string | null
  feature_schema: unknown
  message: string
}
export type ServiceHealth = {
  ok: boolean
  schema_version?: number
  service_status?: string
  inference_status?: 'not_loaded' | 'loading' | 'ready' | 'error'
  model_loaded: boolean
  architecture_version?: number
  downstream_configured?: boolean
  modules?: { spatial_proteomics?: SpatialProteomicsCapability }
}
export type Task = {
  architecture_version?: number; id: string; kind: Kind; status: 'queued' | 'running' | 'completed' | 'failed'; stage: string
  message?: string; progress?: number; processed?: number; total?: number; elapsed_seconds?: number; stage_elapsed_seconds?: number
  filename?: string; manifest?: string; slide_id?: string; created_at?: string | null; updated_at?: string | null
  source_manifest?: string | null; max_downstream_patches?: number | null
  artifacts: Record<string, string>; metrics?: any; feature?: any; results?: Record<string, string> | null
  downstream?: any; error?: string | null; url_root?: string; preview_version?: number
  owner_id?: string; protection?: {version?: number; key_id?: string; protected?: boolean; status?: string; [key: string]: unknown}
  sr_mode?: 'off' | 'preview' | 'model'; sr_status?: 'off' | 'queued' | 'ready' | 'unavailable' | 'failed'; sr_report?: any
  sample?: { index: number; x: number; y: number; selection?: string; selection_scope?: string; tissue_ratio?: number | null; tissue_ratio_source?: string; valid_width?: number; valid_height?: number }; canvas?: {width: number; height: number}; input_source?: Record<string, unknown>
}
// All paths retain the notebook proxy prefix. Hash navigation never changes it.
export function appUrl(path: string): string {
  const pathname = window.location.pathname.replace(/\/index\.html$/, '/')
  const base = pathname.endsWith('/') ? pathname : pathname + '/'
  return base + path.replace(/^\/+/, '')
}
export function artifactUrl(task: Task | undefined, key: string): string | undefined {
  const path = task?.artifacts?.[key]
  if (!path) return undefined
  const version = task?.kind === 'wsi' ? task.preview_version : undefined
  return appUrl(path) + (version == null ? '' : `${path.includes('?') ? '&' : '?'}v=${version}`)
}
let csrfToken: string | null = null
export function setCsrfToken(token: string | null) { csrfToken = token }
function apiErrorMessage(code: string | undefined, fallback: string): string {
  const messages: Record<string, [string, string]> = {
    invalid_credentials: ['用户名或密码不正确。', 'Username or password is incorrect.'],
    rate_limited: ['登录尝试过于频繁，请稍后再试。', 'Too many sign-in attempts. Try again later.'],
    invalid_password: ['密码长度须为 12–128 个字符。', 'Password must contain 12–128 characters.'],
    password_unchanged: ['请选择一个不同的新密码。', 'Choose a different new password.'],
    incorrect_password: ['当前密码不正确。', 'The current password is incorrect.'],
    invalid_current_password: ['当前密码不正确。', 'The current password is incorrect.'],
    invalid_username: ['用户名须为 3–40 个字母、数字、点、下划线或连字符。', 'Username must contain 3–40 letters, numbers, dots, underscores or hyphens.'],
    invalid_display_name: ['显示名称不能超过 80 个字符，也不能包含控制字符。', 'Display name must be at most 80 characters without control characters.'],
    invalid_allowed_roots: ['请输入允许读取的服务器绝对目录，每行一个，不能包含账户私有存储目录。', 'Enter allowed absolute server directories, one per line. Private account storage cannot be exposed.'],
    username_taken: ['此用户名已存在，请选择其他名称。', 'This username already exists. Choose another.'],
    user_not_found: ['找不到此账户。', 'Account not found.'],
    account_unavailable: ['此账户暂不可用，请联系管理员。', 'This account is unavailable. Contact your administrator.'],
    key_unavailable: ['账户数据密钥不可用，请联系管理员恢复原密钥。', 'Your data key is unavailable. Contact your administrator to restore the original key.'],
    invalid_key: ['账户密钥存储异常，请联系管理员。', 'Your account key storage is invalid. Contact your administrator.'],
    self_admin_change: ['请在账户页面修改自己的密码，不能在这里停用自己的管理员权限。', 'Change your password in Account. You cannot disable your own administrator access here.'],
    invalid_role: ['账户角色无效。', 'The account role is invalid.'],
    not_found: ['请求的内容不存在或当前账户无权访问。', 'The requested resource is unavailable to this account.'],
    username_exists: ['此用户名已存在，请选择其他名称。', 'This username already exists. Choose another.'],
    duplicate_username: ['此用户名已存在，请选择其他名称。', 'This username already exists. Choose another.'],
    login_required: ['请先登录，再访问个人工作台。', 'Sign in to access your workspace.'],
    authentication_required: ['登录已失效，请重新登录。', 'Your session has expired. Sign in again.'],
    password_change_required: ['请先更新登录密码。', 'Update your password before continuing.'],
    admin_required: ['此操作仅管理员可用。', 'This action is available to administrators only.'],
    source_forbidden: ['此数据路径尚未授权，请在账户页面查看可用目录或联系管理员。', 'This source path is not authorized. Check your account directories or contact your administrator.'],
    csrf_invalid: ['登录验证已更新，请刷新页面后重试。', 'Session verification has changed. Refresh the page and try again.'],
    csrf_failed: ['登录验证已更新，请刷新页面后重试。', 'Session verification has changed. Refresh the page and try again.'],
    forbidden: ['当前账户没有访问权限。', 'Your account does not have access.'],
    last_admin: ['需要保留至少一个已启用的管理员账户。', 'At least one active administrator must remain.'],
    self_deactivation: ['不能停用当前登录账户。', 'You cannot disable the account you are using.'],
  }
  const localized = code ? messages[code] : undefined
  return localized ? translate(...localized) : fallback
}
export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); this.name = 'ApiError' }
}
export async function request<T>(path: string, init?: RequestInit, timeoutMs = 25000): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  init?.signal?.addEventListener('abort', abort, {once:true})
  if (init?.signal?.aborted) controller.abort()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const requestToken = csrfToken
    const headers = new Headers(init?.headers)
    if (init?.method && !['GET', 'HEAD', 'OPTIONS'].includes(init.method.toUpperCase())) {
      headers.set('X-HistoCodec-Request', '1')
      if (csrfToken) headers.set('X-CSRF-Token', csrfToken)
      if (typeof init.body === 'string') headers.set('Content-Type', 'application/json')
    }
    const response = await fetch(appUrl(path), {cache: 'no-store', credentials: 'same-origin', ...init, headers, signal:controller.signal})
    if (response.status === 204) return undefined as T
    let payload: any
    try { payload = await response.json() } catch {
      if (response.ok) throw new Error(translate(`服务响应异常（HTTP ${response.status}），请检查连接。`, `Invalid server response (HTTP ${response.status}). Check your connection.`))
      payload = {}
    }
    if (!response.ok) {
      if (response.status === 401 && requestToken === csrfToken && path !== 'api/auth/login' && path !== 'api/auth/session') window.dispatchEvent(new Event('histocodec:auth-required'))
      if (response.status === 403 && requestToken === csrfToken && payload?.code === 'password_change_required') window.location.hash = '/account'
      throw new ApiError(apiErrorMessage(payload?.code, typeof payload?.error === 'string' ? payload.error : `HTTP ${response.status}`), response.status, payload?.code)
    }
    return payload as T
  } finally { clearTimeout(timer); init?.signal?.removeEventListener('abort', abort) }
}
export const formatNumber = (value: unknown, digits = 2): string => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString(getLanguage() === 'zh' ? 'zh-CN' : 'en-US', {maximumFractionDigits: digits}) : '—'
export function formatBytes(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const units = ['B', 'KB', 'MB', 'GB']; let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${formatNumber(value, unit ? 1 : 0)} ${units[unit]}`
}
export function duration(seconds?: number): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${Math.floor(seconds)}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`
}
export const taskName = (task: Task) => task.filename || task.slide_id || task.manifest?.split('/').pop() || `${task.kind === 'patch' ? 'Patch' : 'WSI'} · ${task.id.slice(0, 8)}`
export const isActive = (task?: Task) => !!task && (task.status === 'queued' || task.status === 'running')
export const statusLabels = {queued: '排队中', running: '处理中', completed: '已完成', failed: '处理失败'}
export const stages: Record<Kind, {key: string; label: string; detail: string}[]> = {
  patch: [{key: 'input', label: '校验输入', detail: '1024 × 1024 Patch'}, {key: 'loading', label: '加载模型', detail: 'Codec'}, {key: 'encoding', label: '编码压缩', detail: 'Base + Latent'}, {key: 'decoding', label: '图像重建', detail: 'Reconstruction'}, {key: 'analysis', label: '质量与表征', detail: 'Metrics & Features'}],
  wsi: [{key: 'manifest', label: '读取清单', detail: 'WSI manifest'}, {key: 'loading', label: '加载模型', detail: 'Codec'}, {key: 'reconstructing', label: '逐批重建', detail: 'Whole-slide patches'}, {key: 'exporting', label: '导出切片', detail: 'BigTIFF & Features'}, {key: 'downstream', label: '下游分析', detail: 'Slide features'}]
}
