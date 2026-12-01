import { useCallback, useEffect, useState } from 'react'
import { useReducedMotion } from 'motion/react'

export type MotionPreference = 'auto' | 'play' | 'pause'
// The homepage is the single control for animation across all three pages.
const STORAGE_KEY = 'histocodec.home-motion'
const CHANGE_EVENT = 'histocodec:motion-preference'
function readPreference(): MotionPreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved === 'play' || saved === 'pause' ? saved : 'auto'
  } catch { return 'auto' }
}

export function useMotionPreference() {
  const systemReduced = Boolean(useReducedMotion())
  const [motionPreference, setPreference] = useState<MotionPreference>(readPreference)
  useEffect(() => {
    const update = (event: Event) => {
      if (event instanceof StorageEvent) {
        if (event.key === STORAGE_KEY || event.key === null) setPreference(readPreference())
      } else {
        const next = (event as CustomEvent<MotionPreference>).detail
        if (next === 'play' || next === 'pause' || next === 'auto') setPreference(next)
      }
    }
    window.addEventListener(CHANGE_EVENT, update)
    window.addEventListener('storage', update)
    return () => { window.removeEventListener(CHANGE_EVENT, update); window.removeEventListener('storage', update) }
  }, [])
  const reduced = systemReduced && motionPreference !== 'play'
  const paused = motionPreference === 'pause'
  const still = paused || reduced
  const toggleMotion = useCallback(() => {
    const next = still ? 'play' : 'pause'
    setPreference(next)
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* Playback remains usable without storage. */ }
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: next }))
  }, [still])
  return { motionPreference, reduced, paused, still, toggleMotion }
}

export function useDocumentVisible() {
  const [visible, setVisible] = useState(() => !document.hidden)
  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return visible
}
