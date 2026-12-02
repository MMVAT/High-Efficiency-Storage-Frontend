import { ArrowRight, Beaker, CircleDot, Database, FlaskConical, Map, Network } from 'lucide-react'
import { LiquidGlass } from './ui/liquid-glass'
import { useI18n } from '../lib/i18n'
import type { SpatialProteomicsCapability } from '../lib/api'
import './spatial-proteomics-page.css'

/**
 * A stable entrance for the spatial-proteomics workflow. The server contract
 * is intentionally reserved here until an assay, input format, and model are
 * selected. Keeping the page real makes the future workflow discoverable
 * without presenting a disabled upload control as if it were functional.
 */
export function SpatialProteomicsPage({ capability }: { capability?: SpatialProteomicsCapability }) {
  const { t, language } = useI18n()
  const inferenceReady = capability?.inference_ready ?? false
  const fallbackMessage = inferenceReady
    ? t('推理服务已连接。', 'The inference service is connected.')
    : t('空间蛋白能力已登记，等待实验平台和模型接入。', 'The module is reserved until the assay platform and model are connected.')
  const message = capability?.message
  const capabilityMessage = message && !(language === 'en' && /\p{Script=Han}/u.test(message)) ? message : fallbackMessage
  return <main className="spatial-page" data-language={language} data-inference-ready={String(inferenceReady)} data-module-status={capability?.status || 'unknown'}>
    <section className="spatial-hero" aria-labelledby="spatial-title">
      <div className="spatial-hero-copy">
        <span className="eyebrow"><CircleDot size={11} />{t('空间蛋白 · 预留模块', 'SPATIAL PROTEOMICS · RESERVED MODULE')}</span>
        <h1 id="spatial-title">{t('把蛋白表达放回组织空间。', 'Put protein expression back into tissue context.')}</h1>
        <p>{t('本模块规划将蛋白测量值映射到组织切片。接入实验平台与模型后，可在同一流程中完成质控、配准和表达分析。', 'This module will map protein measurements onto tissue sections. Once an assay and model are connected, the workflow will link quality control, registration and expression analysis.')}</p>
        <LiquidGlass className="spatial-status-card">
          <span className="spatial-status-dot" aria-hidden="true" />
          <div><strong>{inferenceReady ? t('推理服务已就绪', 'Inference service ready') : t('模块已预留', 'Module reserved')}</strong><small>{inferenceReady ? t('可以开始空间蛋白分析', 'Spatial-proteomics analysis is available') : t('等待接入实验平台与推理模型', 'Awaiting assay and model integration')}</small></div>
        </LiquidGlass>
        <p className="spatial-capability-message" data-testid="spatial-capability-message" role="status">{capabilityMessage}</p>
      </div>
      <div className="spatial-hero-art" aria-hidden="true">
        <div className="spatial-grid"><span /><span /><span /><span /><span /><span /><span /><span /><span /></div>
        <svg className="spatial-channels" viewBox="0 0 100 100" focusable="false">
          <g className="channel-rose"><ellipse cx="47" cy="48" rx="33" ry="21" transform="rotate(-28 47 48)" />
            {[[17,58],[22,48],[24,52],[62,24],[67,25],[71,29]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="1.1" />)}</g>
          <g className="channel-sage"><ellipse cx="54" cy="49" rx="27" ry="33" transform="rotate(-28 54 49)" />
            {[[34,23],[31,29],[37,25],[75,61],[79,57],[73,66]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="1.1" />)}</g>
        </svg>
        <div className="spatial-art-center"><Map size={31} strokeWidth={1.15} /><span>SPATIAL<br />PROTEIN</span></div>
        <div className="spatial-channel-legend" aria-hidden="true"><span>H&amp;E</span><span>Marker A</span><span>Marker B</span><span>Coords</span></div>
        <i className="spatial-orbit spatial-orbit-one" /><i className="spatial-orbit spatial-orbit-two" />
      </div>
    </section>
    <section className="spatial-workflow" aria-labelledby="spatial-workflow-title">
      <div className="spatial-section-heading"><span className="eyebrow">{t('未来工作流', 'FUTURE WORKFLOW')}</span><h2 id="spatial-workflow-title">{t('从抗体面板到空间表达图', 'From antibody panel to expression map')}</h2><p>{t('规划中的流程沿用工作台的任务队列与账户保护。', 'The planned workflow will use the workspace task queue and account protections.')}</p></div>
      <div className="spatial-workflow-grid">
        <article><span className="spatial-step">01</span><Beaker size={21} /><h3>{t('输入与质控', 'Input & QC')}</h3><p>{t('核对抗体面板、测量矩阵与组织坐标是否匹配。', 'Check that the antibody panel, measurement matrix and tissue coordinates agree.')}</p></article>
        <article><span className="spatial-step">02</span><Network size={21} /><h3>{t('空间对齐', 'Spatial alignment')}</h3><p>{t('将测量位置配准到组织图像，同时保留样本标识与原始坐标。', 'Register measurement sites to the tissue image while retaining sample IDs and source coordinates.')}</p></article>
        <article><span className="spatial-step">03</span><Database size={21} /><h3>{t('表达矩阵与图层', 'Matrices & layers')}</h3><p>{t('导出表达矩阵和空间图层，以便复核和重复分析。', 'Export expression matrices and spatial layers for review and repeat analysis.')}</p></article>
      </div>
    </section>
    <section className="spatial-next" aria-label={t('空间蛋白模块状态', 'Spatial proteomics module status')}>
      <FlaskConical size={19} /><span>{t('下一步：确认实验平台、输入格式与模型接口', 'Next: confirm the assay platform, input format and model interface')}</span><ArrowRight size={16} />
    </section>
  </main>
}
