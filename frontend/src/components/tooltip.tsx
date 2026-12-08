import { createPortal } from "react-dom"

export interface TooltipAnchor {
  rect: DOMRect
  side: "right" | "left" | "top" | "bottom"
}

export function TooltipPill({
  anchor,
  label,
  shortcut,
  subtitle,
}: {
  anchor: TooltipAnchor
  label: string
  shortcut?: string
  subtitle?: string
}) {
  const { rect, side } = anchor
  const style: React.CSSProperties = { position: "fixed", zIndex: 55 }
  if (side === "right") {
    style.left = rect.right + 10
    style.top = rect.top + rect.height / 2
    style.transform = "translateY(-50%)"
  } else if (side === "left") {
    style.left = rect.left - 10
    style.top = rect.top + rect.height / 2
    style.transform = "translate(-100%, -50%)"
  } else if (side === "bottom") {
    style.left = rect.left + rect.width / 2
    style.top = rect.bottom + 10
    style.transform = "translateX(-50%)"
  } else {
    style.left = rect.left + rect.width / 2
    style.top = rect.top - 10
    style.transform = "translate(-50%, -100%)"
  }

  return createPortal(
    <div
      style={style}
      className="hrfna-menu pointer-events-none flex items-center gap-2.5 rounded-2xl border border-border/80 bg-card/95 px-3 py-2 shadow-xl backdrop-blur-xl"
      role="tooltip"
    >
      <span className="text-xs font-semibold whitespace-nowrap">{label}</span>
      {shortcut && (
        <kbd className="rounded-md border border-border/70 bg-accent/70 px-1.5 py-0.5 font-mono text-[9px]">
          {shortcut}
        </kbd>
      )}
      {subtitle && (
        <span className="text-[11px] text-muted-foreground whitespace-nowrap">{subtitle}</span>
      )}
    </div>,
    document.body
  )
}
