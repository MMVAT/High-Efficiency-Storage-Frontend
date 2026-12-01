import { useEffect, useRef, useState } from 'react'
import { motion, useInView } from 'motion/react'
import { ArrowRight, FileImage, Layers3, Network, ScanLine } from 'lucide-react'
import { LiquidGlass } from './ui/liquid-glass'
import { useI18n } from '../lib/i18n'
import './method-flow-motion.css'

interface FlowBox { left: number; top: number; right: number; bottom: number; x: number; y: number }
interface FlowRoutes { width: number; height: number; input: string; branches: string[] }
type Point = [number, number]

// Use layout coordinates so entrance transforms never move the connection ends.
function nodeBox(element: HTMLElement, root: HTMLElement): FlowBox {
  let left = 0
  let top = 0
  let node: HTMLElement | null = element
  while (node && node !== root) {
    left += node.offsetLeft
    top += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  return { left, top, right: left + element.offsetWidth, bottom: top + element.offsetHeight,
    x: left + element.offsetWidth / 2, y: top + element.offsetHeight / 2 }
}

function roundedRoute(points: Point[]): string {
  const pieces = [`M ${points[0][0]} ${points[0][1]}`]
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i - 1]
    const point = points[i]
    const after = points[i + 1]
    const incoming = Math.hypot(point[0] - before[0], point[1] - before[1])
    const outgoing = Math.hypot(after[0] - point[0], after[1] - point[1])
    const radius = Math.min(8, incoming / 2, outgoing / 2)
    if (!incoming || !outgoing) continue
    const entry = [point[0] + (before[0] - point[0]) * radius / incoming,
      point[1] + (before[1] - point[1]) * radius / incoming]
    const exit = [point[0] + (after[0] - point[0]) * radius / outgoing,
      point[1] + (after[1] - point[1]) * radius / outgoing]
    pieces.push(`L ${entry[0]} ${entry[1]} Q ${point[0]} ${point[1]} ${exit[0]} ${exit[1]}`)
  }
  const end = points[points.length - 1]
  pieces.push(`L ${end[0]} ${end[1]}`)
  return pieces.join(' ')
}

/** A conceptual illustration only; this animation does not represent task progress. */
export function MethodFlow({ enabled }: { enabled: boolean }) {
  const { t } = useI18n()
  const flow = useRef<HTMLDivElement>(null)
  const visible = useInView(flow, { amount: .12 })
  const entered = useInView(flow, { amount: .12, once: true })
  const [routes, setRoutes] = useState<FlowRoutes | null>(null)
  const playing = enabled && visible
  const reveal = !enabled || entered

  useEffect(() => {
    const root = flow.current
    if (!root) return
    const input = root.querySelector<HTMLElement>('.flow-input')
    const encoding = root.querySelector<HTMLElement>('.flow-encoding-shell')
    const branchElements = Array.from(root.querySelectorAll<HTMLElement>('.flow-branch'))
    if (!input || !encoding || branchElements.length !== 2) return
    let frame = 0
    const measure = () => {
      const start = nodeBox(input, root)
      const store = nodeBox(encoding, root)
      const branches = branchElements.map(element => nodeBox(element, root))
      const vertical = store.top >= start.bottom
      const below = branches[0].top >= store.bottom
      const inputPath = vertical
        ? roundedRoute([[start.x, start.bottom], [store.x, store.top]])
        : roundedRoute([[start.right, start.y], [store.left, store.y]])
      const branchPaths = branches.map(branch => {
        if (vertical) {
          const spine = branch.left - 18
          return roundedRoute([[spine, store.bottom], [spine, branch.y], [branch.left, branch.y]])
        }
        if (below) {
          const junction = store.bottom + (branches[0].top - store.bottom) / 2
          return roundedRoute([[store.x, store.bottom], [store.x, junction], [branch.x, junction], [branch.x, branch.top]])
        }
        const junction = store.right + (branch.left - store.right) * .45
        return roundedRoute([[store.right, store.y], [junction, store.y], [junction, branch.y], [branch.left, branch.y]])
      })
      const next = { width: root.offsetWidth, height: root.offsetHeight, input: inputPath, branches: branchPaths }
      setRoutes(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    for (const element of [root, input, encoding, ...branchElements]) observer.observe(element)
    schedule()
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [])

  const entrance = (delay: number) => ({
    initial: enabled ? { opacity: 0, y: 12 } : false as const,
    animate: { opacity: reveal ? 1 : 0, y: reveal ? 0 : 12 },
    transition: { duration: enabled ? .6 : 0, delay: enabled ? delay : 0, ease: [.22, 1, .36, 1] as const },
  })

  return (
    <section className="method-flow-section" aria-labelledby="method-flow-title"
      data-flow-motion={playing ? 'playing' : 'paused'} data-flow-connected={Boolean(routes)}>
      <div className="section-heading">
        <div><span className="eyebrow">{t('一份表征，两条路径', 'ONE REPRESENTATION, TWO PATHS')}</span><h2 id="method-flow-title">{t('一次编码，两条使用路径', 'Encode once. Take two paths.')}</h2></div>
        <p>{t('从像素到紧凑表示，再回到图像与分析。', 'From pixels to a compact representation, then to images and analysis.')}<br />{t('概念数据流 · 实际执行进度在工作台展示', 'Conceptual data flow · Follow actual progress in the workspace')}</p>
      </div>
      <div className="method-flow" ref={flow} data-flow-motion={playing ? 'playing' : 'paused'}>
        {routes && (
          <svg className="method-flow-routes" viewBox={`0 0 ${routes.width} ${routes.height}`}
            aria-hidden="true" focusable="false" preserveAspectRatio="none">
            {[routes.input, ...routes.branches].map((route, index) => (
              <g key={index} className={index === 0 ? 'method-flow-route-input' : 'method-flow-route-branch'}>
                <path className="method-flow-route" d={route} />
                <path className="method-flow-signal" d={route} pathLength={100} />
              </g>
            ))}
          </svg>
        )}
        <motion.div className="flow-input" {...entrance(0)}>
          <span className="method-flow-node-glow" aria-hidden="true" />
          <span className="flow-step">{t('01 / 输入', '01 / INPUT')}</span>
          <FileImage size={28} strokeWidth={1.5} aria-hidden="true" />
          <span className="flow-label">{t('原始图像', 'Original image')}</span>
          <strong>{t('病理 Patch', 'Pathology Patch')}</strong>
          <small>1024 × 1024 RGB</small>
        </motion.div>
        <ArrowRight className="flow-arrow" size={22} strokeWidth={1.5} aria-hidden="true" />
        <motion.div className="flow-encoding-shell" {...entrance(.12)}>
          <LiquidGlass className="flow-encoding" contentClassName="flow-encoding-content" refraction={12}>
            <span className="method-flow-node-glow" aria-hidden="true" />
            <span className="flow-step">{t('02 / 编码与存储', '02 / ENCODE & STORE')}</span>
            <Layers3 size={28} strokeWidth={1.5} aria-hidden="true" />
            <span className="flow-label">{t('紧凑存储', 'Compact storage')}</span>
            <strong>{t('Base + 量化 Latent', 'Base + Quantized Latent')}</strong>
            <small>128 × 128 Base + PFC1 Latent</small>
            <div className="storage-chips"><span>{t('已存储 Base', 'Stored Base')}</span><span aria-hidden="true">+</span><span>{t('已存储 Latent', 'Stored Latent')}</span></div>
          </LiquidGlass>
        </motion.div>
        <div className="flow-branches">
          <motion.article className="flow-branch" {...entrance(.24)}>
            <span className="method-flow-node-glow" aria-hidden="true" />
            <div className="flow-branch-icon"><ScanLine size={23} strokeWidth={1.5} aria-hidden="true" /></div>
            <div><span className="flow-step">{t('03A / 图像重建', '03A / RECONSTRUCT')}</span><h3>{t('图像重建', 'Image reconstruction')}</h3><p>{t('Base + Latent → 解码器 → 重建图像', 'Base + Latent → Decoder → Reconstruction')}</p><small>{t('回到像素，查看组织细节与 PSNR / SSIM。', 'Return to pixels to inspect tissue detail and PSNR / SSIM.')}</small></div>
          </motion.article>
          <motion.article className="flow-branch" {...entrance(.32)}>
            <span className="method-flow-node-glow" aria-hidden="true" />
            <div className="flow-branch-icon"><Network size={23} strokeWidth={1.5} aria-hidden="true" /></div>
            <div><span className="flow-step">{t('03B / 语义表征', '03B / REPRESENT')}</span><h3>{t('语义表征', 'Semantic representation')}</h3><p>{t('量化 Latent → 1024 维特征', 'Quantized Latent → 1024-D Feature')}</p><small>{t('聚合切片特征，连接冻结 TransMIL / PAM50。', 'Aggregate slide features for frozen TransMIL / PAM50.')}</small></div>
          </motion.article>
        </div>
      </div>
    </section>
  )
}
