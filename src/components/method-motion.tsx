import { type PointerEvent, type ReactNode } from 'react'
import { motion, useMotionTemplate, useMotionValue } from 'motion/react'

// Local AnimatedGroup/InView and Spotlight adaptations. Reading order and
// scientific values remain unchanged; only presentation follows visibility.
export function methodReveal(enabled: boolean, delay = 0, onScroll = false) {
  const visible = { opacity: 1, y: 0 }
  return {
    initial: enabled ? { opacity: 0, y: 18 } : false as const,
    animate: !onScroll || !enabled ? visible : undefined,
    whileInView: onScroll ? visible : undefined,
    viewport: { once: true, amount: .12 },
    transition: { duration: enabled ? .65 : 0, delay: enabled ? delay : 0, ease: [.2, .75, .25, 1] as const },
  }
}

export function MethodCard({ children, enabled, index }: { children: ReactNode; enabled: boolean; index: number }) {
  const lightX = useMotionValue(0)
  const lightY = useMotionValue(0)
  const light = useMotionTemplate`radial-gradient(260px circle at ${lightX}px ${lightY}px, #eadbf099, transparent 76%)`
  function move(event: PointerEvent<HTMLElement>) {
    if (!enabled || event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    const bounds = event.currentTarget.getBoundingClientRect()
    lightX.set(event.clientX - bounds.left)
    lightY.set(event.clientY - bounds.top)
  }
  return <motion.div className="method-note-shell" {...methodReveal(enabled, index * .09, true)}>
    <article className="method-note" onPointerMove={move}>
      <motion.span className="method-card-light" aria-hidden="true" style={{ background: light }} />
      {children}
    </article>
  </motion.div>
}
