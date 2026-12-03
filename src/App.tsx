import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, ChevronRight, Layers3, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, WifiOff, X } from 'lucide-react'
import { motion, MotionConfig } from 'motion/react'
import { Button } from './components/ui/button'
import { LiquidGlass } from './components/ui/liquid-glass'
import { Tabs, TabsList, TabsTrigger } from './components/ui/tabs'
import { TransitionPanel } from './components/motion-primitives/transition-panel'
import { ArtifactViewer } from './components/artifact-viewer'
import { ResultsPanel } from './components/results-panel'
import { Pipeline, StatusBadge } from './components/pipeline'
import { TaskInput, TaskList, type SubmittedPatchFile } from './components/task-input'
import { CopyText } from './components/copy-text'
import { ArtifactStrip } from './components/artifact-strip'
import { SiteHeader } from './components/site-header'
import { useTasks } from './lib/use-tasks'
import { useI18n } from './lib/i18n'
import { useMobileDrawer } from './lib/use-mobile-drawer'
import { useDocumentVisible, useMotionPreference } from './lib/use-motion-preference'
import { WorkspaceHeading, WorkspaceMotionProvider } from './components/workspace-motion'
import { useAuth, accountDestination } from './lib/auth'
import { artifactUrl, taskName, type Kind, type Task } from './lib/api'
const HomePage = lazy(() => import('./components/home-page').then(module => ({ default: module.HomePage })))
const MethodPage = lazy(() => import('./components/method-page').then(module => ({ default: module.MethodPage })))
const SpatialProteomicsPage = lazy(() => import('./components/spatial-proteomics-page').then(module => ({ default: module.SpatialProteomicsPage })))
const WsiInspection = lazy(() => import('./components/wsi-inspection').then(module => ({ default: module.WsiInspection })))
const LoginPage = lazy(() => import('./components/account-pages').then(module => ({ default: module.LoginPage })))
const AccountPage = lazy(() => import('./components/account-pages').then(module => ({ default: module.AccountPage })))
const AdminPage = lazy(() => import('./components/account-pages').then(module => ({ default: module.AdminPage })))
const SessionLoading = lazy(() => import('./components/account-pages').then(module => ({ default: module.SessionLoading })))

const routeFallback = <div className="route-placeholder" aria-hidden="true"/>

type Route='home'|Kind|'method'|'spatial'|'login'|'account'|'admin'
const getRoute=():Route=>{const name=window.location.hash.replace(/^#\//,'').split('?')[0];return ['patch','wsi','method','spatial','login','account','admin'].includes(name)?name as Route:'home'}
export default function App() {
  const {user}=useAuth()
  return <AccountApp key={`${user?.id || 'anonymous'}:${user?.must_change_password ? 'password' : 'ready'}`}/>
}
function AccountApp() {
  const { user, loading: authLoading } = useAuth()
  const { language, t } = useI18n()
  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
    document.title = t('HistoCodec Studio · 病理图像工作台', 'HistoCodec Studio · Computational pathology')
    document.querySelector('meta[name="description"]')?.setAttribute('content', t('比较病理图像的重建质量、存储开销与语义特征', 'Compare reconstruction quality, storage costs and semantic features'))
  }, [language, t])
  const [requestedRoute,setRoute]=useState<Route>(getRoute)
  const privateRoute = ['patch', 'wsi', 'account', 'admin'].includes(requestedRoute)
  const route: Route = privateRoute && !user ? 'login' : privateRoute && user?.must_change_password ? 'account' : requestedRoute
  useEffect(() => {
    if (authLoading) return
    if (privateRoute && !user) window.location.hash = `/login?next=${requestedRoute}`
    else if (privateRoute && user?.must_change_password && requestedRoute !== 'account') window.location.hash = '/account'
    else if (requestedRoute === 'login' && user) window.location.hash = user.must_change_password ? '/account' : `/${accountDestination()}`
  }, [authLoading, privateRoute, requestedRoute, user])
  const [preview,setPreview]=useState<string>(); const [sidebarOpen,setSidebarOpen]=useState(false)
  const [leftPanelOpen, setLeftPanelOpen] = useState(true)
  const [rightPanelOpen, setRightPanelOpen] = useState(true)
  const leftLabel = leftPanelOpen ? t('收起输入栏', 'Collapse input panel') : t('展开输入栏', 'Expand input panel')
  const rightLabel = rightPanelOpen ? t('收起洞察栏', 'Collapse insights panel') : t('展开洞察栏', 'Expand insights panel')
  const [recoveryRequest,setRecoveryRequest]=useState<{task:Task}>()
  const submittedPatch=useRef<SubmittedPatchFile | null>(null)
  const {tasks,hiddenCounts,removeTask,restoreHidden,selected,select,upsert,connectionError,connectionDetail,health,loading}=useTasks(user && !user.must_change_password ? user.id : undefined)
  const {motionPreference,still}=useMotionPreference()
  const documentVisible=useDocumentVisible()
  useEffect(()=>{const update=()=>{setRoute(getRoute());setSidebarOpen(false)};window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update)},[])
  useEffect(()=>{setPreview(undefined);setRecoveryRequest(undefined);window.scrollTo({top:0,left:0,behavior:'instant'})},[route])
  const onPreview=useCallback((url?:string, selectDraft=true)=>{setPreview(url);if(url && selectDraft)select('patch',undefined)},[select])
  const kind:Kind=route==='wsi'?'wsi':'patch'
  const isWorkspace=route==='patch'||route==='wsi'
  const workspaceMotionEnabled=isWorkspace&&!still&&documentVisible
  const closeSidebar=useCallback(()=>setSidebarOpen(false),[])
  const {modalOpen,panelRef,triggerRef}=useMobileDrawer(sidebarOpen&&isWorkspace,closeSidebar)
  const task=tasks.find(t=>t.id===selected[kind]&&t.kind===kind)
  function submitted(value:Task) {upsert([value]);select(kind,value.id);setSidebarOpen(false)}
  const recoverTask=useCallback(() => {
    if (!task) return
    setRecoveryRequest({task})
    setSidebarOpen(true)
  }, [task])
  return <WorkspaceMotionProvider enabled={workspaceMotionEnabled}><MotionConfig reducedMotion={still?'always':'never'}><div className={`app-shell ${route==='home'?'home-mode':isWorkspace?'workspace-mode':route==='method'?'method-mode':route==='spatial'?'spatial-mode':'account-mode'}`} data-workspace-motion={isWorkspace?(workspaceMotionEnabled?'playing':'paused'):undefined} data-motion-preference={isWorkspace?motionPreference:undefined}>
    <SiteHeader health={health} route={route} reconnecting={Boolean(connectionError)}/>
    {isWorkspace&&connectionError&&<div className="connection-banner" role="status" title={connectionDetail}><WifiOff size={14}/>{connectionError} · {t('已有图像和结果保留。', 'Existing images and results remain available.')}</div>}
    {/* Route themes change on this render, so retire the old page immediately
        and animate only the incoming page under its matching theme. */}
    <Suspense fallback={routeFallback}>
    {authLoading && (privateRoute || route === 'login') ? <SessionLoading/> : <TransitionPanel retainPrevious={false} activeIndex={route==='home'?0:route==='method'?2:route==='login'?3:route==='account'?4:route==='admin'?5:route==='spatial'?6:1} transition={{duration:still?0:.18}} variants={{enter:{opacity:0},center:{opacity:1},exit:{opacity:0}}}>
      {[<HomePage key="home"/>,<main key="workbench" className="workbench"><div className="workspace-bar"><div className="workspace-title"><span className="eyebrow">{t('研究工作台', 'RESEARCH WORKSPACE')}</span><h1>{kind==='patch'?t('Patch 实验','Patch experiments'):t('WSI 任务','WSI tasks')}<span>{kind==='patch'?t('从压缩到重建与表征','Compression, reconstruction and representation'):t('整张切片的重建与下游分析','Whole-slide reconstruction and downstream analysis')}</span></h1></div><div className="workspace-controls"><LiquidGlass className="workspace-switch-glass" refraction={12}><Tabs value={kind} onValueChange={value=>{window.location.hash='/'+value}}><TabsList aria-label={t('工作台类型', 'Workspace type')}>{(['patch','wsi'] as const).map(value=><TabsTrigger key={value} value={value}>{kind===value&&<motion.span className="workspace-tab-highlight" layoutId={workspaceMotionEnabled?'workspace-kind-highlight':undefined} transition={workspaceMotionEnabled?{type:'spring',stiffness:350,damping:32}:{duration:0}}/>}<span>{value==='patch'?t('Patch 实验','Patch experiments'):t('WSI 任务','WSI tasks')}</span></TabsTrigger>)}</TabsList></Tabs></LiquidGlass><div className="workspace-pane-toggles">
          <Button variant="outline" size="icon" aria-label={leftLabel} title={leftLabel} aria-pressed={!leftPanelOpen} onClick={()=>setLeftPanelOpen(open=>!open)}>{leftPanelOpen?<PanelLeftClose size={16}/>:<PanelLeftOpen size={16}/>}</Button>
          <Button variant="outline" size="icon" aria-label={rightLabel} title={rightLabel} aria-pressed={!rightPanelOpen} onClick={()=>setRightPanelOpen(open=>!open)}>{rightPanelOpen?<PanelRightClose size={16}/>:<PanelRightOpen size={16}/>}</Button>
        </div></div><Button ref={triggerRef} className="mobile-input-toggle" variant="outline" size="icon" onClick={()=>setSidebarOpen(!sidebarOpen)} aria-label={t('打开输入和任务列表', 'Open inputs and task list')} aria-expanded={modalOpen} aria-controls="workspace-input-panel">{sidebarOpen?<PanelLeftClose size={17}/>:<PanelLeftOpen size={17}/>}</Button></div>
        <div className="workspace-grid" data-left-collapsed={leftPanelOpen ? undefined : 'true'} data-right-collapsed={rightPanelOpen ? undefined : 'true'}>{modalOpen&&<button type="button" className="mobile-input-scrim" tabIndex={-1} aria-hidden="true" onClick={closeSidebar}/>}<aside ref={panelRef} id="workspace-input-panel" className={`source-panel ${sidebarOpen?'mobile-open':''}`} role={modalOpen?'dialog':undefined} aria-modal={modalOpen||undefined} aria-label={modalOpen?t('输入与任务','Inputs and tasks'):undefined} tabIndex={-1}><div className="mobile-panel-heading"><b>{t('输入与任务','Inputs and tasks')}</b><Button variant="ghost" size="icon" onClick={closeSidebar} aria-label={t('关闭输入面板', 'Close input panel')}><X size={16}/></Button></div><TaskInput recovery={recoveryRequest} submittedPatch={submittedPatch} downstreamConfigured={health?.downstream_configured} key={kind} kind={kind} onSubmitted={submitted} onPreview={onPreview}/><TaskList key={`tasks-${kind}`} kind={kind} tasks={tasks} hiddenCount={hiddenCounts[kind]} onRemove={removeTask} onRestoreHidden={()=>restoreHidden(kind)} selected={selected[kind]} onSelect={id=>{select(kind,id);setSidebarOpen(false)}} onNew={()=>{select(kind,undefined);setSidebarOpen(true)}} loading={loading}/><a className="source-method-link" href="#/method"><BookOpen size={14}/>{t('了解编码与表征方法','Explore encoding and representation')}<ArrowUpRight size={13}/></a></aside>
          <section className="experiment-panel"><WorkspaceHeading identity={`${kind}-${task?.id||'new'}`}><div className="experiment-title"><span className="eyebrow">{task?t('当前实验','ACTIVE EXPERIMENT'):t('新建实验','NEW EXPERIMENT')}</span><h2 title={task?taskName(task):undefined}>{task?taskName(task):kind==='patch'?t('选择一个病理 Patch','Choose a pathology Patch'):t('提交一个 WSI 清单','Submit a WSI manifest')}</h2></div><StatusBadge task={task}/></WorkspaceHeading>
            {task&&<div className="task-context"><span className="mono">{task.id.slice(0,12)}</span><CopyText text={task.id} label={t('复制任务 ID','Copy task ID')}/>{task.protection && <span className={`task-protection${task.protection.status === 'legacy' ? ' task-protection--legacy' : ''}`} title={task.protection.key_id}>{task.protection.status === 'legacy' ? t('历史未加密任务', 'Legacy unencrypted task') : t('密钥保护', 'Key protection')}</span>}{task.manifest&&<><ChevronRight size={12}/><span className="context-path" title={task.manifest}>{task.manifest}</span><CopyText text={task.manifest}/></>}</div>}
            <Pipeline codecVersion={health?.architecture_version} kind={kind} task={task}/>
            {task?.error&&<div className="task-error" role="alert"><strong>{t('处理失败 · 已生成图像可以继续浏览','Processing failed · Generated images remain available')}</strong><p>{task.error}</p><span>{t('恢复后可检查输入，再提交新任务。','Review the restored input before submitting a new task.')}</span><div className="task-error-actions"><Button type="button" variant="outline" size="sm" onClick={recoverTask}>{t('恢复输入','Restore input')}</Button></div></div>}
            {kind==='wsi'?<Suspense fallback={<div className="inspection-placeholder" aria-hidden="true"/>}><WsiInspection key={task?.id||'wsi-new'} task={task}/></Suspense>:<>
              <div className="main-viewer"><ArtifactViewer original={artifactUrl(task,'original_url')||(!task?preview:undefined)} reconstruction={artifactUrl(task,'reconstruction_url')} patchTaskId={task?.id} enableSuperResolution title={t('原图与重建对比', 'Original and reconstruction')} subtitle={t('1024 × 1024 · 拖动分隔线比较组织细节', '1024 × 1024 · Drag the divider to compare tissue detail')} emptyLabel={t('选择左侧图像，开始一次 Patch 实验', 'Choose an image in the input panel to start a Patch experiment')} resetKey={`${task?.id||'patch'}:${artifactUrl(task,'original_url')||preview||''}:${artifactUrl(task,'reconstruction_url')||''}`}/></div>
              <ArtifactStrip key={`patch-${task?.id||'new'}`} task={task} kind="patch"/>
            </>}
            <div className="representation-note"><Layers3 size={16}/><span><b>Base + Latent</b> <ChevronRight size={12}/> {t('图像重建','Reconstruction')} <span className="note-divider">/</span> {(task ? task.architecture_version ?? 11 : health?.architecture_version) === 20 ? 'CONCH CLS · 768D' : t('语义特征','Features')}</span><a href="#/method">{t('概念数据流','Method flow')}<ArrowUpRight size={12}/></a></div>
          </section><aside className="analysis-panel"><ResultsPanel task={task}/></aside>
        </div>
      </main>,<MethodPage key="method"/>,<LoginPage key="login"/>,<AccountPage key="account"/>,<AdminPage key="admin"/>,<SpatialProteomicsPage key="spatial" capability={health?.modules?.spatial_proteomics}/>]}
    </TransitionPanel>}
    </Suspense>
    <footer className="app-footer"><span>HISTOCODEC STUDIO <span className="footer-separator">/</span> {t('计算病理学','Computational Pathology')}</span><span>{t('科研演示，不用于临床诊断','Research demonstration · Not for clinical diagnosis')}</span></footer>
  </div></MotionConfig></WorkspaceMotionProvider>
}
