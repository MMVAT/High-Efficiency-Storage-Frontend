import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, MotionConfig, useInView, useScroll, useTransform } from 'motion/react'
import { ArrowDown, ArrowRight, ArrowUpRight, BookOpen, Box, Maximize, Pause, Play, ScanLine } from 'lucide-react'
import { LiquidGlass } from './ui/liquid-glass'
import { LiquidWsiScene } from './liquid-wsi-scene'
import { HomePathway, Magnetic, PathwayArt } from './home-motion'
import { useMotionPreference } from '../lib/use-motion-preference'
import { useI18n } from '../lib/i18n'
import './home-page.css'

const wsiTexture = new URL('../assets/tcga-ew-a1pc-wsi.jpg', import.meta.url).href

export type HomePageProps = {
  workbenchHref?: string
  methodHref?: string
  /** Optional whole-slide texture; the bundled real WSI is used by default. */
  heroImageSrc?: string
  onEnterWorkbench?: () => void
}

function Reveal({ children, delay = 0, reduced, className = '', onScroll = false }: { children: ReactNode; delay?: number; reduced: boolean; className?: string; onScroll?: boolean }) {
  const visible = { opacity: 1, y: 0, filter: 'blur(0px)' }
  return <motion.div className={className} initial={reduced ? false : { opacity: 0, y: 24, filter: 'blur(5px)' }}
    animate={!onScroll || reduced ? visible : undefined} whileInView={onScroll ? visible : undefined} viewport={{ once: true, amount: .2 }}
    transition={{ duration: reduced ? 0 : .85, delay: reduced ? 0 : delay, ease: [.2, .75, .25, 1] }}>{children}</motion.div>
}

function TitleWords({ text, delay, still }: { text: string; delay: number; still: boolean }) {
  return <span className="home-title-line" aria-hidden="true">{text.split(' ').map((word, index) => <span className="home-title-mask" key={word}>
    <motion.span className="home-title-word" initial={still ? false : { y: '115%', rotateX: -55, opacity: 0, filter: 'blur(8px)' }}
      animate={{ y: '0%', rotateX: 0, opacity: 1, filter: 'blur(0px)' }}
      transition={{ duration: still ? 0 : .9, delay: still ? 0 : delay + index * .085, ease: [.16, 1, .3, 1] }}>{word}{index < text.split(' ').length - 1 ? '\u00a0' : ''}</motion.span>
  </span>)}</span>
}

export function HomePage({ workbenchHref = '#/patch', methodHref = '#/method', heroImageSrc = wsiTexture, onEnterWorkbench }: HomePageProps) {
  const { t, language } = useI18n()
  const { motionPreference, reduced, paused, still, toggleMotion } = useMotionPreference()
  const stageRef = useRef<HTMLElement>(null)
  const stageVisible = useInView(stageRef, { amount: .05 })
  const [documentVisible, setDocumentVisible] = useState(() => !document.hidden)
  useEffect(() => {
    const update = () => setDocumentVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const { scrollYProgress } = useScroll({ target: stageRef, offset: ['start start', 'end start'] })
  const heroY = useTransform(scrollYProgress, [0, 1], [0, -75])
  const heroOpacity = useTransform(scrollYProgress, [0, .42, .82], [1, 1, 0])

  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
    <main className="home-page" data-language={language} data-motion={still ? 'paused' : 'playing'} data-motion-preference={motionPreference} data-page-visible={documentVisible}>
      <section ref={stageRef} className="home-stage" data-visible={stageVisible} aria-labelledby="home-title">
        <LiquidWsiScene textureSrc={heroImageSrc} paused={paused} reducedMotion={reduced} />
        <div className="home-stage-wash" aria-hidden="true" />
        <div className="home-atmosphere" aria-hidden="true"><span className="home-light home-light-one" /><span className="home-light home-light-two" />
          <svg className="home-contours" viewBox="0 0 1440 760" preserveAspectRatio="xMidYMid slice" fill="none">
            <path className="home-contour-track" d="M-180 560C80 180 340 110 750 350S1320 580 1630 100" />
            <path className="home-contour-flow" d="M-180 560C80 180 340 110 750 350S1320 580 1630 100" />
            <path className="home-contour-secondary" d="M-100 540C160 840 430 670 700 600S1250 330 1530 500" />
          </svg>
        </div>

        <motion.div className="home-hero" style={{ y: still ? 0 : heroY, opacity: still ? 1 : heroOpacity }}>
          <Reveal reduced={still} delay={.06}>
            <div className="home-eyebrow"><span /> {t('计算病理 · 图像压缩', 'COMPUTATIONAL PATHOLOGY · IMAGE COMPRESSION')}</div>
          </Reveal>
          <h1 id="home-title" aria-label={t('存储更轻 信息长存', 'Store less. Keep the signal.')}>
            <TitleWords text={t('存储更轻', 'Store less.')} delay={.17} still={still} />
            <em><TitleWords text={t('信息长存', 'Keep the signal.')} delay={.39} still={still} /></em>
          </h1>
          <Reveal reduced={still} delay={.52}>
            <p className="home-lede">{t('减少存储占用，保留可供研究的组织细节。', 'Store less image data while preserving tissue detail for research.')}</p>
            <p className="home-description">{t('从单个图块到整张切片，比较高保真重建的质量，并导出可复用的语义特征。', 'Assess reconstruction fidelity and export reusable features, from a single patch to a whole slide.')}</p>
          </Reveal>
          <Reveal reduced={still} delay={.68}>
            <div className="home-actions">
              <Magnetic disabled={still}><LiquidGlass tone="dark" className="home-primary-glass">
                <span className="home-cta-glint" aria-hidden="true" />
                <a className="home-primary-cta" href={workbenchHref} onClick={onEnterWorkbench}>
                  <ScanLine size={18} strokeWidth={1.6} /><span>{t('进入研究工作台', 'Open workspace')}</span><ArrowUpRight size={18} />
                </a>
              </LiquidGlass></Magnetic>
              <Magnetic disabled={still}><LiquidGlass className="home-secondary-glass">
                <a className="home-secondary-cta" href={methodHref}><BookOpen size={16} strokeWidth={1.5} /><span>{t('探索方法', 'The method')}</span><ArrowRight size={16} /></a>
              </LiquidGlass></Magnetic>
            </div>
            <p className="home-action-note">{t('图块与全切片', 'PATCH AND WHOLE-SLIDE WORKFLOWS')} <span>·</span> {t('共享 CONCH 编码器', 'SHARED CONCH ENCODER')}</p>
          </Reveal>
        </motion.div>

        <div className="home-stage-footer">
          <LiquidGlass className="home-specimen-glass">
            <div className="home-specimen" title={t('TCGA-EW-A1PC-01Z-00-DX1 · 原始 H&E 全切片', 'TCGA-EW-A1PC-01Z-00-DX1 · Original H&E whole slide')}>
              <img decoding="async" src={wsiTexture} alt={t('TCGA-BRCA 原始全切片缩略图', 'Original TCGA-BRCA whole-slide thumbnail')} width="48" height="48" />
              <span><b>{t('真实切片，全新视角。', 'A real slide. A new perspective.')}</b><small>TCGA–BRCA <i>/</i> {t('H&E 全切片', 'H&E WHOLE SLIDE')}</small></span>
            </div>
          </LiquidGlass>
          <button className="home-scroll-cue" onClick={() => document.getElementById('home-explore')?.scrollIntoView({ behavior: still ? 'instant' : 'smooth' })} aria-label={t('了解从压缩到分析的研究流程', 'Explore the workflow from compression to analysis')}><span>{t('探索更多可能', 'EXPLORE THE POSSIBILITIES')}</span><ArrowDown size={15} /></button>
          <LiquidGlass className="home-motion-glass">
            <button className="home-motion-control" type="button" onClick={toggleMotion} aria-label={still ? t('开启全站动画', 'Enable motion across the site') : t('暂停全站动画', 'Pause motion across the site')} aria-pressed={still} title={reduced ? t('当前跟随系统减少动态设置，点击可为首页、工作台和方法介绍开启动画', 'Following your reduced-motion setting. Enable motion for the home, workspace and method pages.') : still ? t('开启全站动画', 'Enable motion across the site') : t('暂停全站动画', 'Pause motion across the site')}>
              {still ? <Play size={12} /> : <Pause size={12} />}<span>{still ? t('开启动态', 'Enable motion') : t('暂停动态', 'Pause motion')}</span>
            </button>
          </LiquidGlass>
        </div>
      </section>

      <section className="home-explore" id="home-explore" aria-labelledby="home-explore-title">
        <section className="home-capabilities" aria-label={t('核心技术特性', 'Core capabilities')}>
          {[
            ['1024² → 128² + Latent', t('双层轻量化压缩', 'Dual-stream compression')],
            ['768-D CONCH CLS', t('量化前语义表征', 'Pre-quantization semantics')],
            ['WSI DeepZoom', t('渐进式全切片阅片', 'Progressive slide viewing')],
            ['Private Key', t('独立账户密钥保护', 'Per-account key protection')],
          ].map(([spec, label]) => <div key={spec}><strong>{spec}</strong><span>{label}</span></div>)}
        </section>
        <Reveal className="home-explore-heading" reduced={still} onScroll>
          <div><span className="home-section-eyebrow">{t('研究路径', 'RESEARCH WORKFLOWS')}</span><h2 id="home-explore-title">{t('从图块重建到切片分析', 'From patch reconstruction to slide analysis')}</h2></div>
          <p>{t('共享 CONCH 编码器提取语义特征，DAT 解码器重建图像。', 'A shared CONCH encoder extracts features; a DAT decoder reconstructs the image.')}<br />{t('在工作台对照原图与重建图，查看实测存储量。', 'Compare the reconstruction with the original and inspect measured file sizes.')}</p>
        </Reveal>
        <div className="home-pathways">
          <HomePathway href={workbenchHref} onClick={onEnterWorkbench} index={0} disabled={still}>
            <div className="home-pathway-top"><span>{t('01 / 图像块', '01 / PATCH')}</span><ScanLine size={20} strokeWidth={1.3} /></div>
            <PathwayArt kind="patch" image={heroImageSrc} />
            <h3>{t('从一块组织开始', 'Start with a tissue patch')}</h3><p>{t('逐步查看编码结果，对照原图检查细胞核与组织边界。', 'Inspect the encoded outputs, then compare nuclei and tissue boundaries with the original.')}</p>
            <div className="home-pathway-bottom"><span>1024² <i>→</i> 128² Base + Latent</span><ArrowUpRight size={19} /></div>
          </HomePathway>
          <HomePathway href="#/wsi" index={1} disabled={still}>
            <div className="home-pathway-top"><span>{t('02 / 全切片', '02 / WHOLE SLIDE')}</span><Maximize size={20} strokeWidth={1.3} /></div>
            <PathwayArt kind="wsi" image={heroImageSrc} />
            <h3>{t('让视野延展至全切片', 'See the whole slide')}</h3><p>{t('按清单重建全切片，选择组织区域查看对应图块。', 'Reconstruct a slide from its manifest and select a region to inspect the corresponding patch.')}</p>
            <div className="home-pathway-bottom"><span>WSI <i>→</i> {t('重建 BigTIFF', 'RECONSTRUCTED BigTIFF')}</span><ArrowUpRight size={19} /></div>
          </HomePathway>
          <HomePathway href={methodHref} index={2} disabled={still}>
            <div className="home-pathway-top"><span>{t('03 / 语义表征', '03 / REPRESENTATION')}</span><Box size={20} strokeWidth={1.3} /></div>
            <PathwayArt kind="feature" image={heroImageSrc} />
            <h3>{t('让表征连接更多可能', 'Connect features to analysis')}</h3><p>{t('将各图块的 CLS 向量汇成切片特征矩阵，供下游模型使用。', 'Collect patch-level CLS vectors into a slide feature matrix for downstream models.')}</p>
            <div className="home-pathway-bottom"><span>{t('768 维 CLS', '768-D CLS')} <i>→</i> {t('下游分析', 'DOWNSTREAM')}</span><ArrowUpRight size={19} /></div>
          </HomePathway>
        </div>
        <div className="home-colophon"><span><i /> {t('为计算病理研究而构建', 'BUILT FOR COMPUTATIONAL PATHOLOGY')}</span><span>{t('真实 H&E 全切片 · TCGA–BRCA', 'Real H&E whole slide · TCGA–BRCA')}</span></div>
      </section>
    </main>
    </MotionConfig>
  )
}

export default HomePage
