import { useEffect, useRef, useState } from 'react'
import { motion, useInView } from 'motion/react'
import { ArrowRight, FileImage, Layers3, Network, ScanLine } from 'lucide-react'
import { LiquidGlass } from './ui/liquid-glass'
import { useI18n } from '../lib/i18n'
import './method-flow-motion.css'

interface FlowBox { left: number; top: number; right: number; bottom: number; x: number; y: number }
interface FlowRoutes { width: number; height: number; input: string; branches: string[] }
type FlowNode = 'input' | 'encoding' | 'reconstruct' | 'represent'
const routeEnds: FlowNode[] = ['input', 'reconstruct', 'represent']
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
  const [activeNode, setActiveNode] = useState<FlowNode | null>(null)
  const callouts = {
    input: t('1024² RGB 病理图块 → 共享编码器', '1024² RGB pathology patch → shared encoder'),
    encoding: t('病理图块 → 空间标记与 CLS 向量', 'Pathology patch → spatial tokens and a CLS vector'),
    reconstruct: t('128² 底图与量化潜变量 → 重建图块', '128² base image and quantized latent → reconstructed patch'),
    represent: t('量化前 CLS 向量 → 每个图块一行 768 维特征', 'Pre-quantization CLS → one 768-D feature row per patch'),
  }
  const nodeClass = (node: FlowNode) => !activeNode ? '' : activeNode === node ? ' is-highlighted' : ' is-dimmed'
  const selector = (node: FlowNode, label: string) => <button type="button" className="flow-node-select"
    aria-label={label} aria-pressed={activeNode === node} aria-controls="method-inspector-text"
    onClick={() => setActiveNode(previous => previous === node ? null : node)} />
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
        <div><span className="eyebrow">{t('统一编码架构', 'UNIFIED ARCHITECTURE')}</span><h2 id="method-flow-title">{t('共享编码器，两条输出路径', 'One encoder, two output paths')}</h2></div>
        <p>{t('空间标记保留重建所需的局部信息，CLS 向量概括图块的语义。', 'Spatial tokens carry local detail for reconstruction; the CLS vector summarizes the patch.')}<br />{t('概念数据流 · 实际执行进度在工作台展示', 'Conceptual data flow · Follow actual progress in the workspace')}</p>
      </div>
      <div className="method-flow" ref={flow} data-flow-motion={playing ? 'playing' : 'paused'}>
        {routes && (
          <svg className="method-flow-routes" viewBox={`0 0 ${routes.width} ${routes.height}`}
            aria-hidden="true" focusable="false" preserveAspectRatio="none">
            {[routes.input, ...routes.branches].map((route, index) => (
              <g key={index} className={(index === 0 ? 'method-flow-route-input' : 'method-flow-route-branch') +
                (!activeNode ? '' : activeNode === 'encoding' || activeNode === routeEnds[index] ? ' is-highlighted' : ' is-dimmed')}>
                <path className="method-flow-route" d={route} />
                <path className="method-flow-signal" d={route} pathLength={100} />
              </g>
            ))}
          </svg>
        )}
        <motion.div className={'flow-input' + nodeClass('input')} {...entrance(0)}>
          {selector('input', t('病理 Patch', 'Pathology Patch'))}
          <span className="method-flow-node-glow" aria-hidden="true" />
          <span className="flow-step">{t('01 / 输入', '01 / INPUT')}</span>
          <FileImage size={28} strokeWidth={1.5} aria-hidden="true" />
          <span className="flow-label">{t('原始图像', 'Original image')}</span>
          <strong>{t('病理 Patch', 'Pathology Patch')}</strong>
          <small>1024 × 1024 RGB</small>
        </motion.div>
        <ArrowRight className="flow-arrow" size={22} strokeWidth={1.5} aria-hidden="true" />
        <motion.div className={'flow-encoding-shell' + nodeClass('encoding')} {...entrance(.12)}>
          {selector('encoding', 'CONCH ViT-B/16')}
          <LiquidGlass className="flow-encoding" contentClassName="flow-encoding-content" refraction={12}>
            <span className="method-flow-node-glow" aria-hidden="true" />
            <span className="flow-step">{t('02 / 共享编码器', '02 / SHARED ENCODER')}</span>
            <Layers3 size={28} strokeWidth={1.5} aria-hidden="true" />
            <span className="flow-label">{t('学生编码器', 'Student encoder')}</span>
            <strong>CONCH ViT-B/16</strong>
            <small>LoRA · rank 16</small>
            <div className="storage-chips"><span>CLS</span><span aria-hidden="true">+</span><span>Patch tokens</span></div>
          </LiquidGlass>
        </motion.div>
        <div className="flow-branches">
          <motion.article className={'flow-branch' + nodeClass('reconstruct')} {...entrance(.24)}>
            {selector('reconstruct', t('图像重建', 'Image reconstruction'))}
            <span className="method-flow-node-glow" aria-hidden="true" />
            <div className="flow-branch-icon"><ScanLine size={23} strokeWidth={1.5} aria-hidden="true" /></div>
            <div><span className="flow-step">{t('03A / 图像重建', '03A / RECONSTRUCT')}</span><h3>{t('图像重建', 'Image reconstruction')}</h3><p>{t('128² PNG Base + 16×32×32 uint8 Latent → DAT', '128² PNG Base + 16×32×32 uint8 latent → DAT')}</p><small>{t('对照原图检查组织细节，用 PSNR 和 SSIM 衡量重建质量。', 'Compare tissue detail with the original and measure fidelity using PSNR and SSIM.')}</small></div>
          </motion.article>
          <motion.article className={'flow-branch' + nodeClass('represent')} {...entrance(.32)}>
            {selector('represent', t('语义表征', 'Semantic representation'))}
            <span className="method-flow-node-glow" aria-hidden="true" />
            <div className="flow-branch-icon"><Network size={23} strokeWidth={1.5} aria-hidden="true" /></div>
            <div><span className="flow-step">{t('03B / 语义表征', '03B / REPRESENT')}</span><h3>{t('语义表征', 'Semantic representation')}</h3><p>{t('量化前的 CLS → 768 维特征', 'Pre-quantization CLS → 768-D feature')}</p><small>{t('每个 Patch 生成一行，可导出整张切片的特征矩阵。', 'Export one feature row per patch as a slide matrix.')}</small></div>
          </motion.article>
        </div>
      </div>
      <div className="method-flow-inspector" aria-live="polite">
        <span id="method-inspector-text">{activeNode ? callouts[activeNode] : t('选择节点，查看输入与输出。', 'Select a stage to inspect its input and output.')}</span>
        {activeNode && <button type="button" onClick={() => {
          flow.current?.querySelector<HTMLButtonElement>('.flow-node-select[aria-pressed="true"]')?.focus()
          setActiveNode(null)
        }}>{t('清除选择', 'Clear selection')}</button>}
      </div>
    </section>
  )
}
