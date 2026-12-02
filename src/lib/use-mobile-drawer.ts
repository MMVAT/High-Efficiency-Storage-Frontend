import { useEffect, useRef, useState } from 'react'

const MOBILE_QUERY = '(max-width: 760px)'
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keep the existing form mounted while its mobile presentation behaves as a dialog. */
export function useMobileDrawer(open: boolean, onClose: () => void) {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches)
  const panelRef = useRef<HTMLElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const modalOpen = open && mobile

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY)
    const update = () => setMobile(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!modalOpen) return
    const panel = panelRef.current
    if (!panel) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusable = () => Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(node =>
      node.tabIndex >= 0 && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden')
    const first = () => focusable()[0] ?? panel
    first().focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'Tab') {
        const nodes = focusable()
        const firstNode = nodes[0] ?? panel
        const lastNode = nodes[nodes.length - 1] ?? panel
        const active = document.activeElement
        if (!panel.contains(active) || (event.shiftKey && active === firstNode) || (!event.shiftKey && active === lastNode)) {
          event.preventDefault()
          const destination = event.shiftKey ? lastNode : firstNode
          destination.focus()
        }
      }
    }
    document.addEventListener('keydown', keydown)
    return () => {
      document.body.style.overflow = oldOverflow
      document.removeEventListener('keydown', keydown)
      // A route change or desktop resize must not focus a disappearing control.
      const destination = opener?.isConnected && !panel.contains(opener) && opener !== document.body ? opener : triggerRef.current
      if (window.matchMedia(MOBILE_QUERY).matches && /^#\/(patch|wsi)/.test(window.location.hash) && destination?.isConnected && destination.getClientRects().length) {
        destination.focus({ preventScroll: true })
      }
    }
  }, [modalOpen, onClose])

  return { modalOpen, panelRef, triggerRef }
}
