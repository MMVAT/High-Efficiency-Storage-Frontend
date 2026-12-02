import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronRight, FolderLock, KeyRound, Loader2, LockKeyhole, Plus, Search, Settings2, ShieldCheck, UserRound, Users, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useI18n } from '../lib/i18n'
import { accountDestination, useAuth, type AccountUser } from '../lib/auth'
import { request } from '../lib/api'
import { useMotionPreference } from '../lib/use-motion-preference'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { LiquidGlass } from './ui/liquid-glass'
import './account-pages.css'

const tissue = new URL('../assets/tcga-ew-a1pc-wsi.jpg', import.meta.url).href
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const roots = (value: string) => [...new Set(value.split('\n').map(path => path.trim()).filter(Boolean))]

function AccountSurface({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { still } = useMotionPreference()
  return <motion.main className={`account-page ${className}`} initial={still ? false : { opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .4 }}>{children}</motion.main>
}
function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={`account-notice${error ? ' account-notice--error' : ''}`} role={error ? 'alert' : 'status'}>{error ? <LockKeyhole size={16}/> : <ShieldCheck size={16}/>}<span>{children}</span></div>
}
export function SessionLoading() {
  const { t } = useI18n()
  return <main className="account-loading" role="status"><Loader2 size={22} className="account-spinner"/><p>{t('正在连接个人空间', 'Connecting to your workspace')}</p></main>
}
export function LoginPage() {
  const { t } = useI18n()
  const { login, error: sessionError } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = new URLSearchParams(window.location.hash.split('?')[1] || '').has('changed')
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    const destination = accountDestination()
    try { const user = await login(username.trim(), password); setPassword(''); window.location.hash = user.must_change_password ? '/account' : `/${destination}` }
    catch (error) { setError(message(error)) }
    finally { setBusy(false) }
  }
  return <AccountSurface className="login-page">
    <section className="login-story" aria-label={t('个人研究空间', 'Your research space')}>
      <div className="login-tissue"><img decoding="async" src={tissue} alt=""/><div className="login-tissue-wash"/></div>
      <div className="login-story-content"><span className="eyebrow">{t('专注探索 · 独立守护', 'EXPLORE FREELY. KEEP IT YOURS.')}</span><h1>{t('你的研究，', 'Your research,')}<br/><span>{t('专属空间。', 'your own space.')}</span></h1><p>{t('从每一块组织细节，到整张切片的发现。回到你的数据，继续下一步探索。', 'From the finest tissue detail to whole-slide discoveries. Return to your data and take the next step.')}</p></div>
      <LiquidGlass className="login-assurance" refraction={12}><ShieldCheck size={24}/><div><b>{t('独立账户 · 独立密钥', 'A personal account. A dedicated key.')}</b><span>{t('任务、图像与结果仅在你的空间中访问。', 'Your tasks, images and results stay in your workspace.')}</span></div></LiquidGlass>
    </section>
    <LiquidGlass className="account-card login-card" refraction={10}><div className="account-icon"><UserRound size={23}/></div><span className="eyebrow">{t('欢迎回来', 'WELCOME BACK')}</span><h2>{t('登录 HistoCodec', 'Sign in to HistoCodec')}</h2><p className="account-lede">{t('继续你的病理图像实验。', 'Continue your pathology image experiments.')}</p>
      {changed && <Notice>{t('密码已更新，请使用新密码重新登录。', 'Password updated. Sign in with your new password.')}</Notice>}
      {(error || sessionError) && <Notice error>{error || sessionError}</Notice>}
      <form className="account-form" onSubmit={submit}><label>{t('用户名', 'Username')}<Input name="username" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required maxLength={40} autoFocus placeholder={t('输入管理员分配的用户名', 'Your assigned username')}/></label><label>{t('密码', 'Password')}<Input name="password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required/></label><Button className="account-primary" type="submit" disabled={busy}>{busy ? <Loader2 className="account-spinner" size={17}/> : <ArrowRight size={17}/>} {busy ? t('正在登录', 'Signing in') : t('进入个人工作台', 'Enter your workspace')}</Button></form>
      <p className="account-footnote">{t('账户由管理员创建。如需开通账户或重置密码，请联系管理员。', 'Accounts are created by your administrator. Contact them for access or a password reset.')}</p><a href="#/method" className="account-text-link">{t('先了解我们的方法', 'Explore the methods')}<ChevronRight size={14}/></a>
    </LiquidGlass>
  </AccountSurface>
}

export function AccountPage() {
  const { t } = useI18n()
  const { user, changePassword } = useAuth()
  const [current, setCurrent] = useState(''), [next, setNext] = useState(''), [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  if (!user) return null
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('')
    if (next !== confirm) { setError(t('两次输入的新密码不一致。', 'The new passwords do not match.')); return }
    setBusy(true)
    try { await changePassword(current, next) } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  return <AccountSurface><header className="account-page-heading"><div><span className="eyebrow">{t('个人空间', 'YOUR SPACE')}</span><h1>{t('账户与数据保护', 'Account & data protection')}</h1><p>{t('管理登录方式，了解你的独立数据空间。', 'Manage your sign-in and your private data space.')}</p></div>{!user.must_change_password && <Button asChild variant="outline"><a href="#/patch">{t('返回工作台', 'Back to workspace')}<ArrowRight size={15}/></a></Button>}</header>
    {user.must_change_password && <Notice>{t('首次登录或密码重置后，请先设置自己的密码。更新后重新登录，即可进入工作台。', 'Set a personal password after your first sign-in or a password reset. Then sign in again to open your workspace.')}</Notice>}
    <div className="account-overview-grid"><LiquidGlass className="account-card" refraction={10}><div className="account-card-heading"><div className="account-icon"><UserRound size={22}/></div><div><h2>{user.display_name || user.username}</h2><p>@{user.username} · {user.role === 'admin' ? t('管理员', 'Administrator') : t('研究账户', 'Research account')}</p></div></div><div className="account-facts"><div><span>{t('数据空间', 'Data space')}</span><b>{t('仅自己可访问', 'Private to your account')}</b></div><div><span>{t('数据密钥', 'Data key')}</span><b><ShieldCheck size={14}/>{t('已启用', 'Active')}</b></div><div><span>{t('密钥编号', 'Key identifier')}</span><code>{user.key_id}</code></div></div><p className="account-footnote">{t('密钥由服务器托管，用于加密保护你的数据。修改登录密码不会影响数据密钥。', 'Your server-managed key protects your stored data. Changing your password keeps your data key intact.')}</p><div className="account-roots"><h3><FolderLock size={16}/>{t('可用 WSI 数据目录', 'Available WSI source directories')}</h3>{user.allowed_roots?.length ? <ul>{user.allowed_roots.map(root => <li key={root}><code>{root}</code></li>)}</ul> : <p>{t('WSI 数据目录由管理员配置。Patch 文件可直接上传。', 'Ask your administrator to configure WSI source directories. Patch files can be uploaded directly.')}</p>}</div></LiquidGlass>
      <LiquidGlass className="account-card" refraction={10}><div className="account-card-heading"><div className="account-icon"><KeyRound size={22}/></div><div><h2>{t('更新登录密码', 'Update your password')}</h2><p>{t('至少 12 个字符。更新后将重新登录。', 'At least 12 characters. You will sign in again afterwards.')}</p></div></div>{error && <Notice error>{error}</Notice>}<form className="account-form" onSubmit={submit}><input className="sr-only" name="username" value={user.username} autoComplete="username" readOnly tabIndex={-1}/><label>{t('当前密码', 'Current password')}<Input type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)}/></label><label>{t('新密码', 'New password')}<Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={next} onChange={e => setNext(e.target.value)}/></label><label>{t('确认新密码', 'Confirm new password')}<Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirm} onChange={e => setConfirm(e.target.value)}/></label><Button type="submit" className="account-primary" disabled={busy}>{busy ? <Loader2 size={16} className="account-spinner"/> : <Check size={16}/>} {t('保存新密码', 'Save new password')}</Button></form></LiquidGlass>
    </div>
  </AccountSurface>
}

type Draft = { username: string; display_name: string; password: string; role: 'user' | 'admin'; allowedRoots: string }
const emptyDraft: Draft = { username: '', display_name: '', password: '', role: 'user', allowedRoots: '' }
export function AdminPage() {
  const { t } = useI18n()
  const { user: self, refresh } = useAuth()
  const [users, setUsers] = useState<AccountUser[]>([]), [loading, setLoading] = useState(true), [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null), [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<Draft>(emptyDraft), [busy, setBusy] = useState(false), [error, setError] = useState(''), [success, setSuccess] = useState('')
  const [confirmAction, setConfirmAction] = useState<'deactivate' | 'password' | null>(null), [resetPassword, setResetPassword] = useState('')
  const selected = users.find(user => user.id === selectedId)
  useEffect(() => {
    if (self?.role !== 'admin') { setLoading(false); return }
    const controller = new AbortController()
    request<{users: AccountUser[]}>('api/admin/users', { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setUsers(data.users) }).catch(e => { if (!controller.signal.aborted) setError(message(e)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [self?.role])
  if (self?.role !== 'admin') return <AccountSurface><Notice error>{t('此页面仅管理员可访问。', 'This page is available to administrators only.')}</Notice><Button asChild variant="outline"><a href="#/patch">{t('返回工作台', 'Back to workspace')}</a></Button></AccountSurface>
  function edit(user?: AccountUser) {
    setCreating(!user); setSelectedId(user?.id || null); setConfirmAction(null); setError(''); setSuccess(''); setResetPassword('')
    setDraft(user ? { username: user.username, display_name: user.display_name, password: '', role: user.role, allowedRoots: (user.allowed_roots || []).join('\n') } : {...emptyDraft})
  }
  function upsert(user: AccountUser) { setUsers(previous => [user, ...previous.filter(item => item.id !== user.id)]); return user }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setSuccess('')
    try {
      const value = creating ? { username: draft.username.trim(), display_name: draft.display_name.trim(), password: draft.password, role: draft.role, allowed_roots: roots(draft.allowedRoots) } : { display_name: draft.display_name.trim(), role: draft.role, allowed_roots: roots(draft.allowedRoots) }
      const {user} = await request<{user: AccountUser}>(creating ? 'api/admin/users' : `api/admin/users/${selectedId}`, { method: 'POST', body: JSON.stringify(value) })
      upsert(user); setCreating(false); setSelectedId(user.id); setDraft({...draft, password: ''}); setSuccess(creating ? t('账户已创建。请通过可信渠道告知用户临时密码，首次登录需要修改。', 'Account created. Give the temporary password to the user through a trusted channel. They must change it on first sign-in.') : t('账户设置已保存。', 'Account settings saved.'))
      if (user.id === self?.id) await refresh()
    } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  async function accountAction(action: 'active' | 'password') {
    if (!selected) return
    setBusy(true); setError(''); setSuccess('')
    try {
      const {user} = await request<{user: AccountUser}>(`api/admin/users/${selected.id}${action === 'password' ? '/password' : ''}`, { method: 'POST', body: JSON.stringify(action === 'password' ? { password: resetPassword } : { active: !selected.active }) })
      upsert(user); setConfirmAction(null); setResetPassword(''); setSuccess(action === 'password' ? t('临时密码已重置，原有登录已失效。用户下次登录时需要修改密码。', 'Temporary password reset and existing sessions revoked. The user must set a new password at next sign-in.') : user.active ? t('账户已启用。', 'Account enabled.') : t('账户已停用，原有登录已失效。数据继续保留。', 'Account disabled and existing sessions revoked. Their data is retained.'))
    } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  const visible = users.filter(user => `${user.username} ${user.display_name}`.toLowerCase().includes(query.toLowerCase()))
  return <AccountSurface className="admin-page"><header className="account-page-heading"><div><span className="eyebrow">{t('管理中心', 'ADMINISTRATION')}</span><h1>{t('账户与访问管理', 'Accounts & access')}</h1><p>{t('创建独立研究空间，管理账户状态和数据来源。', 'Create private research spaces and manage accounts and source access.')}</p></div><Button onClick={() => edit()}><Plus size={16}/>{t('创建账户', 'Create account')}</Button></header>
    <div className="admin-summary"><span><Users size={16}/><b>{users.length}</b>{t('个账户', 'accounts')}</span><span><ShieldCheck size={16}/><b>{users.filter(user => user.active).length}</b>{t('个已启用', 'active')}</span><span><FolderLock size={16}/>{t('数据按账户独立保存', 'Data stays separate for each account')}</span></div>
    <div className="admin-grid"><LiquidGlass className="account-card admin-directory" refraction={10}><div className="admin-search"><Search size={16}/><Input aria-label={t('搜索账户', 'Search accounts')} placeholder={t('搜索姓名或用户名', 'Search name or username')} value={query} onChange={e => setQuery(e.target.value)}/></div><div className="admin-user-list" aria-label={t('账户列表', 'Account list')}>{loading ? <p role="status">{t('正在读取账户', 'Loading accounts')}</p> : visible.length ? visible.map(user => <button key={user.id} type="button" className={`admin-user${selectedId === user.id ? ' is-selected' : ''}`} onClick={() => edit(user)} aria-pressed={selectedId === user.id}><span className="admin-avatar">{(user.display_name || user.username).slice(0, 1).toUpperCase()}</span><span className="admin-user-name"><b>{user.display_name || user.username}{user.id === self.id && <small>{t('你', 'you')}</small>}</b><span>@{user.username} · {user.role === 'admin' ? t('管理员', 'Admin') : t('研究账户', 'Researcher')}</span></span><span className={`account-status${user.active ? '' : ' is-disabled'}`}>{user.active ? t('启用', 'Active') : t('停用', 'Disabled')}</span><ChevronRight size={14}/></button>) : <p>{t('没有匹配的账户。', 'No matching accounts.')}</p>}</div></LiquidGlass>
      <LiquidGlass className="account-card admin-editor" refraction={10}>{(creating || selected) ? <><div className="account-card-heading"><div className="account-icon">{creating ? <Plus size={22}/> : <Settings2 size={22}/>}</div><div><h2>{creating ? t('创建研究账户', 'Create a research account') : t('账户设置', 'Account settings')}</h2><p>{creating ? t('每个账户自动分配独立数据密钥。', 'Each account receives a dedicated data key.') : `@${selected?.username}`}</p></div><Button size="icon" variant="ghost" className="admin-close" aria-label={t('关闭账户设置', 'Close account settings')} onClick={() => { setCreating(false); setSelectedId(null); setError(''); setSuccess('') }}><X size={16}/></Button></div>{error && <Notice error>{error}</Notice>}{success && <Notice>{success}</Notice>}
      <form className="account-form" onSubmit={save}><div className="account-form-row"><label>{t('用户名', 'Username')}<Input required name="username" autoComplete="off" maxLength={40} minLength={3} pattern="[A-Za-z0-9_.-]+" disabled={!creating} value={draft.username} onChange={e => setDraft({...draft, username: e.target.value})}/></label><label>{t('显示名称', 'Display name')}<Input required maxLength={80} value={draft.display_name} onChange={e => setDraft({...draft, display_name: e.target.value})}/></label></div><label>{t('账户角色', 'Role')}<select value={draft.role} disabled={selected?.id === self.id} onChange={e => setDraft({...draft, role: e.target.value as Draft['role']})}><option value="user">{t('研究账户', 'Research account')}</option><option value="admin">{t('管理员', 'Administrator')}</option></select></label>{creating && <label>{t('初始临时密码', 'Initial temporary password')}<Input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={draft.password} onChange={e => setDraft({...draft, password: e.target.value})}/><span className="account-hint">{t('至少 12 个字符；首次登录必须修改。', 'At least 12 characters; must be changed at first sign-in.')}</span></label>}<label>{t('允许访问的 WSI 数据目录', 'Allowed WSI source directories')}<textarea rows={3} value={draft.allowedRoots} onChange={e => setDraft({...draft, allowedRoots: e.target.value})} placeholder={t('每行一个服务器绝对路径', 'One absolute server path per line')}/><span className="account-hint">{t('授权目录内的清单及其引用图像可用于 WSI 任务。仅填写该账户可以读取的目录，留空仍可上传 Patch。', 'Manifests and referenced images must be in approved directories. Add only paths this account may read. Patch uploads work with no directories assigned.')}</span></label><Button type="submit" disabled={busy}>{busy ? <Loader2 size={16} className="account-spinner"/> : <Check size={16}/>} {creating ? t('创建账户', 'Create account') : t('保存设置', 'Save settings')}</Button></form>
      {selected && !creating && <div className="admin-actions"><div className="admin-key"><KeyRound size={15}/><span>{t('密钥编号', 'Key identifier')}</span><code>{selected.key_id}</code></div>{selected.id === self.id ? <a href="#/account" className="account-text-link">{t('前往账户页面修改自己的密码', 'Change your password in Account')}<ArrowRight size={14}/></a> : <><div className="admin-action-buttons"><Button variant="outline" disabled={busy} onClick={() => { setConfirmAction('password'); setResetPassword('') }}>{t('重置密码', 'Reset password')}</Button><Button variant="outline" disabled={busy} onClick={() => selected.active ? setConfirmAction('deactivate') : void accountAction('active')}>{selected.active ? t('停用账户', 'Disable account') : t('启用账户', 'Enable account')}</Button></div>{confirmAction && <form className="admin-confirm" onSubmit={e => { e.preventDefault(); void accountAction(confirmAction === 'password' ? 'password' : 'active') }}><h3>{confirmAction === 'password' ? t('确认重置登录密码', 'Confirm password reset') : t('确认停用此账户', 'Confirm account deactivation')}</h3><p>{confirmAction === 'password' ? t('此操作会退出该账户的所有登录。设置新的临时密码并通知用户，用户登录后必须再次修改。', 'This signs the account out everywhere. Set a new temporary password and inform the user. They must change it at next sign-in.') : t('此账户将无法登录或继续访问结果，历史数据和密钥会保留，可随时重新启用。', 'This account will be signed out and lose access to results. Its data and key are retained, and access can be restored.')}</p>{confirmAction === 'password' && <label>{t('新的临时密码', 'New temporary password')}<Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={resetPassword} onChange={e => setResetPassword(e.target.value)}/></label>}<div><Button type="submit" disabled={busy}>{t('确认操作', 'Confirm')}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => { setConfirmAction(null); setResetPassword('') }}>{t('取消', 'Cancel')}</Button></div></form>}</>}</div>}</> : <div className="admin-empty"><div className="account-icon"><Users size={25}/></div><h2>{t('每位研究者，一个独立空间', 'A private space for every researcher')}</h2><p>{t('选择账户管理访问，或创建一个新的研究账户。管理员身份不会提供其他账户的图像和结果访问权。', 'Choose an account to manage access, or create a new research account. Administrators do not gain access to other accounts’ images or results.')}</p>{error && <Notice error>{error}</Notice>}<Button variant="outline" onClick={() => edit()}><Plus size={16}/>{t('创建账户', 'Create account')}</Button></div>}</LiquidGlass></div>
  </AccountSurface>
}
