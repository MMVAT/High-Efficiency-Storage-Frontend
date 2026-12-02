import { useEffect, useRef, type ReactNode, type PointerEvent } from 'react'
import { motion, useInView, useMotionTemplate, useMotionValue, useSpring } from 'motion/react'

// Locally authored adaptations of Motion Primitives' Magnetic, Spotlight and
// AnimatedGroup patterns. Keep pointer work local and never move a touch target.
const spring = { stiffness: 180, damping: 22, mass: .55 }

export function Magnetic({ children, disabled }: { children: ReactNode; disabled: boolean }) {
  const x = useSpring(0, spring)
  const y = useSpring(0, spring)
  useEffect(() => { if (disabled) { x.jump(0); y.jump(0) } }, [disabled, x, y])
  function move(event: PointerEvent<HTMLDivElement>) {
    if (disabled || event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    const bounds = event.currentTarget.getBoundingClientRect()
    x.set(Math.max(-6, Math.min(6, (event.clientX - bounds.left - bounds.width / 2) * .07)))
    y.set(Math.max(-5, Math.min(5, (event.clientY - bounds.top - bounds.height / 2) * .14)))
  }
  return <motion.div className="home-magnetic" style={{ x, y }} onPointerMove={move} onPointerLeave={() => { x.set(0); y.set(0) }}>{children}</motion.div>
}

export function HomePathway({ children, href, onClick, index, disabled }: {
  children: ReactNode; href: string; onClick?: () => void; index: number; disabled: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { amount: .2 })
  const tiltX = useSpring(0, spring)
  const tiltY = useSpring(0, spring)
  const lightX = useMotionValue(160)
  const lightY = useMotionValue(80)
  const light = useMotionTemplate`radial-gradient(240px circle at ${lightX}px ${lightY}px, #eadff38c, transparent 75%)`
  useEffect(() => { if (disabled) { tiltX.jump(0); tiltY.jump(0) } }, [disabled, tiltX, tiltY])
  function move(event: PointerEvent<HTMLAnchorElement>) {
    if (disabled || event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - bounds.left, y = event.clientY - bounds.top
    lightX.set(x); lightY.set(y)
    tiltX.set((.5 - y / bounds.height) * 4)
    tiltY.set((x / bounds.width - .5) * 4)
  }
  return <motion.div ref={ref} className="home-pathway-shell" data-visible={inView}
    initial={disabled ? false : { opacity: 0, y: 38, filter: 'blur(5px)' }}
    whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
    animate={disabled ? { opacity: 1, y: 0, filter: 'blur(0px)' } : undefined}
    viewport={{ once: true, amount: .15 }}
    transition={{ duration: disabled ? 0 : .75, delay: disabled ? 0 : index * .12, ease: [.2, .75, .25, 1] }}>
    <motion.a className="home-pathway" href={href} onClick={onClick}
      style={{ rotateX: tiltX, rotateY: tiltY, transformPerspective: 900 }}
      onPointerMove={move} onPointerLeave={() => { tiltX.set(0); tiltY.set(0) }}
      whileTap={disabled ? undefined : { scale: .988 }}>
      <motion.span className="home-pathway-spotlight" style={{ background: light }} aria-hidden="true" />
      {children}
    </motion.a>
  </motion.div>
}

export function PathwayArt({ kind, image }: { kind: 'patch' | 'wsi' | 'feature'; image: string }) {
  return <div className={`home-pathway-art is-${kind}`} aria-hidden="true">
    {kind === 'patch' && <div className="home-patch-layers">
      <span className="home-patch-layer layer-back" /><span className="home-patch-layer layer-middle" />
      <span className="home-patch-layer layer-front"><img decoding="async" src={image} alt="" loading="lazy" /></span>
      <span className="home-patch-bracket bracket-a" /><span className="home-patch-bracket bracket-b" />
    </div>}
    {kind === 'wsi' && <div className="home-mini-slide"><img decoding="async" src={image} alt="" loading="lazy" /><span className="home-slide-glint" /><span className="home-slide-grid" /><span className="home-slide-corner corner-a" /><span className="home-slide-corner corner-b" /></div>}
    {kind === 'feature' && <svg className="home-feature-network" viewBox="0 0 270 110" fill="none">
      <path className="home-network-track" d="M45 55H112Q133 55 145 36L156 20H225M112 55H225M112 55Q133 55 145 74L156 90H225" />
      <path className="home-network-flow" d="M45 55H112Q133 55 145 36L156 20H225M112 55H225M112 55Q133 55 145 74L156 90H225" />
      <rect className="home-feature-core" x="26" y="36" width="38" height="38" rx="12" />
      <path d="m37 51 8-4 8 4-8 4-8-4Zm0 5 8 4 8-4m-16 5 8 4 8-4" stroke="#9674a5" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      {[20, 55, 90].map((y, index) => <g key={y} className={`home-feature-node node-${index}`}><circle cx="225" cy={y} r="10" /><circle cx="225" cy={y} r="3" /></g>)}
    </svg>}
  </div>
}
