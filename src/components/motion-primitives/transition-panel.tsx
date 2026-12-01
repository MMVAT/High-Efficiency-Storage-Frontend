'use client';
import {
  AnimatePresence,
  Transition,
  Variant,
  motion,
  MotionProps,
} from 'motion/react';
import { cn } from '@/lib/utils';

export type TransitionPanelProps = {
  children: React.ReactNode[];
  className?: string;
  transition?: Transition;
  activeIndex: number;
  /** Disable for routes whose surrounding theme changes with the active page. */
  retainPrevious?: boolean;
  variants?: { enter: Variant; center: Variant; exit: Variant };
} & MotionProps;

export function TransitionPanel({
  children,
  className,
  transition,
  variants,
  activeIndex,
  retainPrevious = true,
  ...motionProps
}: TransitionPanelProps) {
  const panel = (
    <motion.div
      key={activeIndex}
      variants={variants}
      transition={transition}
      initial='enter'
      animate='center'
      exit='exit'
      {...motionProps}
    >
      {children[activeIndex]}
    </motion.div>
  );
  return (
    <div className={cn('relative', className)}>
      {retainPrevious ? <AnimatePresence
        initial={false}
        mode='popLayout'
        custom={motionProps.custom}
      >
        {panel}
      </AnimatePresence> : panel}
    </div>
  );
}
