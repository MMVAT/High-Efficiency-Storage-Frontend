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
  const capabilityMessage = capability?.message || t('空间蛋白能力已登记，等待实验平台和模型接入。', 'Spatial-proteomics capability is registered and awaits assay and model integration.')
  return <main className="spatial-page" data-language={language} data-inference-ready={String(inferenceReady)} data-module-status={capability?.status || 'unknown'}>
    <section className="spatial-hero" aria-labelledby="spatial-title">
      <div className="spatial-hero-copy">
        <span className="eyebrow"><CircleDot size={11} />{t('空间蛋白 · 预留模块', 'SPATIAL PROTEOMICS · RESERVED MODULE')}</span>
        <h1 id="spatial-title">{t('把蛋白表达放回组织空间。', 'Put protein expression back into tissue context.')}</h1>
        <p>{t('这里将承接空间蛋白数据的上传、质控、空间表达图和下游分析。当前先保留入口与结果结构，等待确定实验平台和推理模型。', 'This space will host spatial-protein uploads, quality control, spatial expression maps and downstream analysis. The entrance and result structure are reserved while the assay and inference model are being specified.')}</p>
        <LiquidGlass className="spatial-status-card">
          <span className="spatial-status-dot" aria-hidden="true" />
          <div><strong>{inferenceReady ? t('推理服务已就绪', 'Inference service ready') : t('模块已预留', 'Module reserved')}</strong><small>{inferenceReady ? t('可以开始空间蛋白分析', 'Spatial-proteomics analysis is available') : t('尚未接入推理服务', 'Inference service not connected yet')}</small></div>
        </LiquidGlass>
        <p className="spatial-capability-message" data-testid="spatial-capability-message" role="status">{capabilityMessage}</p>
      </div>
      <div className="spatial-hero-art" aria-hidden="true">
        <div className="spatial-grid"><span /><span /><span /><span /><span /><span /><span /><span /><span /></div>
        <div className="spatial-art-center"><Map size={31} strokeWidth={1.15} /><span>SPATIAL<br />PROTEIN</span></div>
        <i className="spatial-orbit spatial-orbit-one" /><i className="spatial-orbit spatial-orbit-two" />
      </div>
    </section>
    <section className="spatial-workflow" aria-labelledby="spatial-workflow-title">
      <div className="spatial-section-heading"><span className="eyebrow">{t('未来工作流', 'FUTURE WORKFLOW')}</span><h2 id="spatial-workflow-title">{t('从测量到空间表征', 'From measurement to spatial representation')}</h2><p>{t('页面先把数据、图像和分析的边界固定下来，接入模型后可以沿用同一套任务队列和账户保护。', 'The page establishes the boundaries between data, images and analysis so the same task queue and account protection can be reused when a model is connected.')}</p></div>
      <div className="spatial-workflow-grid">
        <article><span className="spatial-step">01</span><Beaker size={21} /><h3>{t('输入与质控', 'Input & QC')}</h3><p>{t('预留抗体面板、坐标、组织图像和测量矩阵的验证入口。', 'Validate antibody panels, coordinates, tissue images and measurement matrices.')}</p></article>
        <article><span className="spatial-step">02</span><Network size={21} /><h3>{t('空间对齐', 'Spatial alignment')}</h3><p>{t('将蛋白信号与 H&E 或其他组织图像对齐，保留样本和坐标元数据。', 'Align protein signals with H&E or other tissue images while retaining sample and coordinate metadata.')}</p></article>
        <article><span className="spatial-step">03</span><Database size={21} /><h3>{t('表达矩阵与图层', 'Matrices & layers')}</h3><p>{t('预留可下载的表达矩阵、空间图层和可复现的分析任务。', 'Prepare downloadable expression matrices, spatial layers and reproducible analysis tasks.')}</p></article>
      </div>
    </section>
    <section className="spatial-next" aria-label={t('空间蛋白模块状态', 'Spatial proteomics module status')}>
      <FlaskConical size={19} /><span>{t('下一步：确定数据格式、实验平台和模型接口', 'Next: define the data format, assay platform and model interface')}</span><ArrowRight size={16} />
    </section>
  </main>
}
