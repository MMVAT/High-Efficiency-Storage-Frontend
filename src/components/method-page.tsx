import { useRef, useState } from 'react'
import { motion, MotionConfig, useInView } from 'motion/react'
import { ArrowUpRight, ArrowRight, Layers3, ScanLine, Network } from 'lucide-react'
import { Button } from './ui/button'
import { LiquidGlass } from './ui/liquid-glass'
import { artifactUrl, type Task } from '../lib/api'
import { useDocumentVisible, useMotionPreference } from '../lib/use-motion-preference'
import { useI18n } from '../lib/i18n'
import { MethodFlow } from './method-flow'
import { MethodCard, methodReveal } from './method-motion'
import './method-page.css'
import './method-motion.css'

const wsiExample = new URL('../assets/tcga-ew-a1pc-wsi.jpg', import.meta.url).href

export function MethodPage({ example }: { example?: Task }) {
  const { t, language } = useI18n()
  const { motionPreference, still } = useMotionPreference()
  const documentVisible = useDocumentVisible()
  const enabled = !still && documentVisible
  const specimenRef = useRef<HTMLElement>(null)
  const specimenVisible = useInView(specimenRef, { amount: .15 })
  const originalUrl = artifactUrl(example, 'original_url')
  const [failedOriginalUrl, setFailedOriginalUrl] = useState<string>()
  const hasPatch = Boolean(originalUrl && originalUrl !== failedOriginalUrl)

  return (
    <MotionConfig reducedMotion={still ? 'always' : 'never'}>
    <main className="method-page" data-language={language} data-motion={enabled ? 'playing' : 'paused'} data-motion-preference={motionPreference}>
      <div className="method-intro">
        <div className="method-copy">
          <motion.span className="eyebrow" {...methodReveal(enabled)}>{t('方法介绍 / 图 06', 'THE METHOD / FIGURE 06')}</motion.span>
          <h1><motion.span className="method-title-line" {...methodReveal(enabled, .08)}>{t('让病理图像更轻。', 'Lighter pathology images.')}</motion.span><motion.em className="method-title-line" {...methodReveal(enabled, .18)}>{t('让信息继续可用。', 'Keep the information useful.')}</motion.em></h1>
          <motion.p {...methodReveal(enabled, .27)}>{t('HistoCodec 将高分辨率病理图像编码为小尺寸 Base 与量化 Latent，用一份紧凑表示连接图像重建和语义表征。', 'HistoCodec encodes high-resolution pathology images as a small Base image and quantized Latent, connecting reconstruction and semantic features through one compact representation.')}</motion.p>
          <motion.div className="method-actions" {...methodReveal(enabled, .35)}>
            <LiquidGlass tone="dark" className="method-primary-glass" refraction={12}>
              <Button asChild size="lg"><a href="#/patch">{t('进入 Patch 工作台', 'Open Patch workspace')} <ArrowUpRight size={16} aria-hidden="true" /></a></Button>
            </LiquidGlass>
            <LiquidGlass className="method-secondary-glass" refraction={10}>
              <Button asChild variant="outline" size="lg"><a href="#/wsi">{t('WSI 任务', 'WSI tasks')} <ArrowRight size={16} aria-hidden="true" /></a></Button>
            </LiquidGlass>
          </motion.div>
          <dl className="method-specs" aria-label={t('方法中的图像与特征维度', 'Image and feature dimensions')}>
            <motion.div {...methodReveal(enabled, .42)}><dt>1024<sup>2</sup></dt><dd>{t('输入 Patch', 'Input Patch')}</dd></motion.div>
            <motion.div {...methodReveal(enabled, .49)}><dt>128<sup>2</sup></dt><dd>{t('Base 图像', 'Base image')}</dd></motion.div>
            <motion.div {...methodReveal(enabled, .56)}><dt>1024<span>{t(' 维', '-D')}</span></dt><dd>{t('语义特征', 'Semantic features')}</dd></motion.div>
          </dl>
        </div>

        <motion.figure ref={specimenRef} className={`method-specimen ${hasPatch ? 'is-patch' : 'is-wsi'}`}
          data-specimen-motion={enabled && specimenVisible ? 'playing' : 'paused'} {...methodReveal(enabled, .15)}>
          <span className="method-specimen-halo" aria-hidden="true" />
          <svg className="method-specimen-trail" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect x=".6" y=".6" width="98.8" height="98.8" rx="6" pathLength="100" />
          </svg>
          <div className="method-specimen-topline">
            <span><i className="method-live-dot" aria-hidden="true" />{t('组织病理学', 'HISTOPATHOLOGY')}</span>
            <small>{hasPatch ? t('原始 Patch', 'ORIGINAL PATCH') : t('H&E 全切片', 'H&E WHOLE SLIDE')}</small>
          </div>
          <div className="method-specimen-image">
            <img src={hasPatch ? originalUrl : wsiExample}
              alt={hasPatch ? t('已有实验中的真实病理 Patch', 'Real pathology Patch from a saved experiment') : t('TCGA-EW-A1PC-01Z-00-DX1 真实 H&E 全切片缩略图', 'Real H&E whole-slide thumbnail from TCGA-EW-A1PC-01Z-00-DX1')}
              onError={() => { if (hasPatch) setFailedOriginalUrl(originalUrl) }} />
          </div>
          <figcaption className="specimen-caption">
            <strong>{hasPatch ? t('真实组织，从这里开始。', 'It starts with real tissue.') : t('真实 WSI 示例', 'A real WSI example')}</strong>
            <span>{hasPatch ? t('来自工作台已生成的原始图像', 'Original image from a saved workspace result') : 'TCGA–BRCA · TCGA-EW-A1PC-01Z-00-DX1'}</span>
          </figcaption>
        </motion.figure>
      </div>

      <MethodFlow enabled={enabled} />

      <div className="method-notes">
        <MethodCard enabled={enabled} index={0}>
          <div className="method-note-top"><span className="eyebrow">{t('01 / 图像块', '01 / PATCH')}</span><ScanLine size={22} strokeWidth={1.5} aria-hidden="true" /></div>
          <h3>{t('看见压缩与重建', 'See compression and reconstruction')}</h3>
          <p>{t('上传 PNG / JPEG 病理 Patch，逐步浏览 Base、量化 Latent、重建图像与语义特征。拖动滑块比较原图与重建，查看质量指标和实际存储量。', 'Upload a PNG or JPEG pathology Patch to inspect its Base, quantized Latent, reconstruction and semantic features. Drag the comparison slider to compare images, and review quality metrics and actual storage.')}</p>
          <a href="#/patch">{t('打开 Patch 实验', 'Open Patch experiment')} <ArrowUpRight size={16} aria-hidden="true" /></a>
        </MethodCard>
        <MethodCard enabled={enabled} index={1}>
          <div className="method-note-top"><span className="eyebrow">{t('02 / 全切片', '02 / WHOLE SLIDE')}</span><Layers3 size={22} strokeWidth={1.5} aria-hidden="true" /></div>
          <h3>{t('从局部走向整张切片', 'From regions to the whole slide')}</h3>
          <p>{t('提交服务器上的 CSV 清单，查看逐批更新的 WSI 预览、已完成的 Patch 和坐标。点击预览选择区域，下载重建 BigTIFF 与特征矩阵。', 'Submit a server-side manifest CSV to follow batch updates to the WSI preview, completed Patches and coordinates. Select a region in the preview, then download the reconstructed BigTIFF and feature matrix.')}</p>
          <a href="#/wsi">{t('打开 WSI 任务', 'Open WSI tasks')} <ArrowUpRight size={16} aria-hidden="true" /></a>
        </MethodCard>
        <MethodCard enabled={enabled} index={2}>
          <div className="method-note-top"><span className="eyebrow">{t('03 / 语义表征', '03 / REPRESENTATION')}</span><Network size={22} strokeWidth={1.5} aria-hidden="true" /></div>
          <h3>{t('为下游分析保留表征', 'Preserve features for downstream analysis')}</h3>
          <p>{t('由量化 Latent 生成 1024 维语义特征，送入冻结 TransMIL 演示头，查看四类 PAM50 概率与实际使用的 Patch 数量。', 'Generate 1024-dimensional semantic features from quantized Latent and pass them to a frozen TransMIL demonstration head. Review four-class PAM50 probabilities and the number of Patches actually used.')}</p>
          <span className="method-research">{t('科研演示用途 · 不用于临床诊断', 'For research demonstration · Not for clinical diagnosis')}</span>
        </MethodCard>
      </div>

      <motion.section className="method-boundaries" aria-labelledby="method-reading-title" {...methodReveal(enabled, 0, true)}>
        <div className="method-boundaries-heading">
          <span className="eyebrow">{t('结果解读', 'READ THE RESULTS')}</span>
          <h2 id="method-reading-title">{t('如何读懂结果', 'How to read the results')}</h2>
          <p>{t('每种可视化，都有明确的含义。', 'Each visualization has a specific meaning.')}</p>
        </div>
        <dl className="method-reading-guide">
          <motion.div {...methodReveal(enabled, 0.00, true)}><dt>{t('Latent / 特征可视化', 'Latent / feature views')}</dt><dd>{t('展示归一化后的数值分布，不表示组织空间位置或注意力。', 'These views show normalized value distributions, not tissue locations or attention maps.')}</dd></motion.div>
          <motion.div {...methodReveal(enabled, 0.08, true)}><dt>{t('全切片预览', 'Whole-slide preview')}</dt><dd>{t('网页展示切片缩略预览；完整重建图像通过 BigTIFF 下载查看。', 'The page displays a slide thumbnail. Download the BigTIFF to view the full reconstruction.')}</dd></motion.div>
          <motion.div {...methodReveal(enabled, 0.16, true)}><dt>{t('实际存储比较', 'Actual storage comparison')}</dt><dd>{t('比较输入 Patch 与 Base + Latent 的实际字节。按需读取 WSI 时，输入参考值为 Patch 的 PNG 编码量。', 'Compares the actual bytes of the input Patch with Base + Latent. When reading a WSI on demand, the input reference is the PNG-encoded Patch size.')}</dd></motion.div>
        </dl>
      </motion.section>
    </main>
    </MotionConfig>
  )
}
