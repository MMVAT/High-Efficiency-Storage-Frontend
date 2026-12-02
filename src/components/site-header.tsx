import { useEffect, useRef, useState } from 'react'
import type { ServiceHealth } from '../lib/api'
import { useAuth } from '../lib/auth'
import { BookOpen, ChevronDown, Github, Home, Layers3, LogIn, LogOut, ScanLine, Settings2, UserRound, FlaskConical } from 'lucide-react'
import { LiquidGlass } from './ui/liquid-glass'
import { useI18n } from '../lib/i18n'

type SiteHeaderProps = {
  route: 'home' | 'patch' | 'wsi' | 'method' | 'spatial' | 'login' | 'account' | 'admin'
  health?: ServiceHealth
  reconnecting: boolean
}

/** One navigation shell for the landing page, both workbenches, and the method page. */
export function SiteHeader({ route, health, reconnecting }: SiteHeaderProps) {
  const { t, language, setLanguage } = useI18n()
  const { user, loading, logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { setMenuOpen(false) }, [route])
  useEffect(() => {
    if (!menuOpen) return
    const outside = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenuOpen(false); triggerRef.current?.focus() } }
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [menuOpen])
  async function signOut() { setBusy(true); setError(''); try { await logout() } catch (error) { setError(error instanceof Error ? error.message : '') } finally { setBusy(false) } }
  const inference = health?.inference_status ?? (health?.model_loaded ? 'ready' : 'not_loaded')
  const service = reconnecting ? 'retrying' : health?.ok ? inference : 'connecting'
  const codecVersion = health?.architecture_version
  const serviceLabels = {
    not_loaded: t('服务在线 · 模型按需加载', 'Service online · Model loads on demand'),
    ready: t('推理就绪', 'Inference ready'),
    loading: t('模型加载中', 'Inference model loading'),
    error: t('模型加载失败', 'Inference model unavailable'),
    connecting: t('连接计算服务', 'Connecting to compute service'),
    retrying: t('连接重试中', 'Reconnecting'),
  }
  const workspaceActive = route === 'patch' || route === 'wsi'
  const serviceLabel = serviceLabels[service]

  return (
    <header className={`app-header site-header${route === 'home' ? ' site-header--home' : ''}`}>
      <a className="site-brand" href="#/" aria-label={t('HistoCodec Studio 首页','HistoCodec Studio home')}>
        <span className="site-brand-mark" aria-hidden="true"><Layers3 size={23} strokeWidth={1.5} /></span>
        <span className="site-brand-name">HistoCodec <span>Studio</span></span>
        {codecVersion && <span className="site-brand-version">V{codecVersion}</span>}
      </a>

      <LiquidGlass className="site-nav-glass" refraction={14}>
        <nav className="site-nav" aria-label={t('主导航','Main navigation')}>
          <a href="#/" aria-label={t('首页','Home')} aria-current={route === 'home' ? 'page' : undefined}>
            <Home size={15} strokeWidth={1.7} aria-hidden="true" /><span>{t('首页','Home')}</span>
          </a>
          <a href={route === 'wsi' ? '#/wsi' : '#/patch'} aria-label={t('工作台','Workspace')} aria-current={workspaceActive ? 'page' : undefined}>
            <ScanLine size={15} strokeWidth={1.7} aria-hidden="true" /><span>{t('工作台','Workspace')}</span>
          </a>
          <a href="#/method" aria-label={t('方法介绍','Methods')} aria-current={route === 'method' ? 'page' : undefined}>
            <BookOpen size={15} strokeWidth={1.7} aria-hidden="true" /><span>{t('方法介绍','Methods')}</span>
          </a>
          <a href="#/spatial" aria-label={t('空间蛋白','Spatial protein')} aria-current={route === 'spatial' ? 'page' : undefined}>
            <FlaskConical size={15} strokeWidth={1.7} aria-hidden="true" /><span>{t('空间蛋白','Spatial protein')}</span>
          </a>
        </nav>
      </LiquidGlass>

      <div className="site-utilities">
        {(route === 'home' || route === 'login') && <div className="site-language" role="group" aria-label={t('界面语言','Interface language')}>
          <button type="button" lang="zh-CN" aria-label="切换为中文" aria-pressed={language === 'zh'} onClick={() => setLanguage('zh')}>中</button>
          <button type="button" lang="en" aria-label="Switch to English" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>EN</button>
        </div>}
        <div className={`site-service site-service--${service}`} role="status" aria-label={serviceLabel} title={serviceLabel}>
          <span className="site-service-dot" aria-hidden="true" />
          <span className="site-service-label" aria-hidden="true">{serviceLabel}</span>
        </div>
        <a className="site-github" href="https://github.com/MMVAT/High-Efficiency-Storage-Frontend" target="_blank" rel="noreferrer" aria-label={t('GitHub 项目（在新标签页打开）','GitHub project (opens in a new tab)')} title={t('GitHub 项目','GitHub project')}>
          <Github size={16} strokeWidth={1.7} aria-hidden="true" /><span>GitHub</span>
        </a>
        {!loading && (user ? <div className="site-account" ref={menuRef}><button ref={triggerRef} className="site-account-trigger" type="button" aria-label={t('账户菜单', 'Account menu')} aria-expanded={menuOpen} aria-controls="site-account-menu" onClick={() => setMenuOpen(!menuOpen)}><UserRound size={15}/><span>{user.display_name || user.username}</span><ChevronDown size={12}/></button>{menuOpen && <div id="site-account-menu" className="site-account-menu"><div className="site-account-identity"><b>{user.display_name || user.username}</b><span>@{user.username}</span></div><a href="#/account" onClick={() => setMenuOpen(false)}><UserRound size={15}/>{t('账户与数据保护', 'Account & data protection')}</a>{user.role === 'admin' && !user.must_change_password && <a href="#/admin" onClick={() => setMenuOpen(false)}><Settings2 size={15}/>{t('管理中心', 'Administration')}</a>}<button type="button" disabled={busy} onClick={() => void signOut()}><LogOut size={15}/>{busy ? t('正在退出', 'Signing out') : t('退出登录', 'Sign out')}</button>{error && <p role="alert">{error}</p>}</div>}</div> : <a className="site-login" href="#/login" aria-label={t('登录', 'Sign in')}><LogIn size={15}/><span>{t('登录', 'Sign in')}</span></a>)}
      </div>
    </header>
  )
}
