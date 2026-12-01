import { createContext, useContext, type ReactNode } from 'react'
import { motion } from 'motion/react'

const WorkspaceMotionContext = createContext({ enabled: false })
export function WorkspaceMotionProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <WorkspaceMotionContext.Provider value={{ enabled }}>{children}</WorkspaceMotionContext.Provider>
}
export function useWorkspaceMotion() { return useContext(WorkspaceMotionContext) }

/** A task change cues the new context without remounting its viewer or form. */
export function WorkspaceHeading({ children, identity }: { children: ReactNode; identity: string }) {
  const { enabled } = useWorkspaceMotion()
  return <motion.div key={identity} className="experiment-heading"
    initial={enabled ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }}
    transition={{ duration: enabled ? .38 : 0, ease: [.2, .75, .25, 1] }}>{children}</motion.div>
}
