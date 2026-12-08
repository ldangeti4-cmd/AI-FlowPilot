import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { cn } from "../lib/utils"

export type FlyoutSide = "beside-right" | "beside-left" | "above" | "below"

/** Position a fixed flyout from the trigger's bounding rect, clamped to viewport. */
export function anchorFlyout(
  rect: DOMRect,
  side: FlyoutSide
): React.CSSProperties {
  const style: React.CSSProperties = { position: "fixed" }
  const margin = 10
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(320, vw - 24)

  if (side === "beside-right" || side === "beside-left") {
    style.width = width
    style.left = side === "beside-right" ? rect.right + margin : rect.left - margin - width
    const estimated = Math.min(420, vh - 76)
    style.top = Math.max(12, Math.min(rect.top - 6, vh - estimated - 12))
  } else {
    style.width = width
    style.left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, vw - width - 12))
    if (side === "above") {
      style.bottom = vh - rect.top + margin
    } else {
      style.top = rect.bottom + margin
    }
  }
  return style
}

/**
 * Smart-anchored glassmorphic flyout. Opens on hover (85ms) with a 220ms
 * close grace, pins on click, closes on Escape / outside click.
 */
export function Flyout({
  anchorRect,
  open,
  pinned,
  side,
  onMouseEnter,
  onMouseLeave,
  onClose,
  children,
  className,
}: {
  anchorRect: DOMRect
  open: boolean
  pinned: boolean
  side: FlyoutSide
  onMouseEnter: () => void
  onMouseLeave: () => void
  onClose: () => void
  children: React.ReactNode
  className?: string
}) {
  const [style, setStyle] = useState<React.CSSProperties>({})
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setStyle(anchorFlyout(anchorRect, side))
  }, [open, side, anchorRect])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    const onDown = (e: PointerEvent) => {
      if (pinned && panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onDown)
    }
  }, [open, pinned, onClose])

  if (!open) return null

  return createPortal(
    <div
      ref={panelRef}
      style={style}
      className={cn(
        "z-40 flex max-h-[calc(100vh-4.5rem)] w-80 max-w-[calc(100vw-1.5rem)] flex-col",
        className
      )}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="hrfna-menu flex max-h-[calc(100vh-4.75rem)] w-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/95 shadow-2xl backdrop-blur-xl">
        {children}
      </div>
    </div>,
    document.body
  )
}
