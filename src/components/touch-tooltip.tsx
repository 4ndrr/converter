import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

const LONG_PRESS_MS = 450
const SHOW_MS = 1600
const MOVE_TOLERANCE = 10

/**
 * Tooltip that also works on touch screens. Radix tooltips ignore touch on purpose,
 * so here a long press (~0.45 s) shows the label and swallows the click that follows;
 * a normal tap still triggers the button. Mouse hover and keyboard focus work as usual.
 *
 * The trigger is a wrapping <span>, so disabled buttons (pointer-events: none) still get a tooltip.
 */
export function TouchTooltip({ label, children, narrowOnly = false }: {
  label: string
  children: ReactNode
  /** only show the label on narrow screens (where the button has no visible text) */
  narrowOnly?: boolean
}) {
  const [open, setOpen] = useState(false)
  const pressTimer = useRef<number | undefined>(undefined)
  const hideTimer = useRef<number | undefined>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const swallowClick = useRef(false)

  const cancelPress = () => { window.clearTimeout(pressTimer.current); start.current = null }
  useEffect(() => () => { window.clearTimeout(pressTimer.current); window.clearTimeout(hideTimer.current) }, [])

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <span
          className="inline-flex select-none [-webkit-touch-callout:none]"
          onPointerDown={(e) => {
            if (e.pointerType !== 'touch') return
            start.current = { x: e.clientX, y: e.clientY }
            window.clearTimeout(pressTimer.current)
            pressTimer.current = window.setTimeout(() => {
              swallowClick.current = true
              setOpen(true)
              // Light haptic tick on Android (only allowed after a real user interaction).
              if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8)
              window.clearTimeout(hideTimer.current)
              hideTimer.current = window.setTimeout(() => setOpen(false), SHOW_MS)
            }, LONG_PRESS_MS)
          }}
          onPointerMove={(e) => {
            const s = start.current
            if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE) cancelPress()
          }}
          onPointerUp={cancelPress}
          onPointerCancel={cancelPress}
          // A long press must not also trigger the button (or close the tooltip right away).
          onClickCapture={(e) => {
            if (!swallowClick.current) return
            swallowClick.current = false
            e.preventDefault()
            e.stopPropagation()
          }}
          // No system context menu / magnifier on long press.
          onContextMenu={(e) => { if (swallowClick.current || start.current) e.preventDefault() }}
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent className={cn(narrowOnly && 'sm:hidden')}>{label}</TooltipContent>
    </Tooltip>
  )
}
