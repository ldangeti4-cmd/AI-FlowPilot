import {
  Columns3,
  GripHorizontal,
  GripVertical,
  Minus,
  RotateCcw,
  Rows3,
  X,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { cn } from "../lib/utils"
import { Flyout, type FlyoutSide } from "./flyout"
import { TooltipPill, type TooltipAnchor } from "./tooltip"

export type DockPreset = "left" | "right" | "top" | "bottom" | "free"
export type DockOrientation = "vertical" | "horizontal"

export interface DockItemDef {
  id: string
  label: string
  shortcut?: string
  subtitle?: string
  icon: (active: boolean) => React.ReactNode
  active: boolean
  statusDot?: "unread" | "busy"
  onSelect: () => void
  flyout?: React.ReactNode
}

export interface DockPreferences {
  preset: DockPreset
  orientation: DockOrientation
  minimized: boolean
  freePos: { x: number; y: number }
  itemOrder: string[]
}

const STORAGE_KEY = "hrfna.dock.v1"
export const DOCK_EVENT = "hrfna:dock-change"

const DEFAULT_PREFS: DockPreferences = {
  preset: "left",
  orientation: "vertical",
  minimized: false,
  freePos: { x: 16, y: 84 },
  itemOrder: [],
}

export function loadDockPrefs(): DockPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return DEFAULT_PREFS
}

function saveDockPrefs(prefs: DockPreferences) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  window.dispatchEvent(new CustomEvent(DOCK_EVENT))
}

const SNAP_DIST = 42

function presetStyle(prefs: DockPreferences): React.CSSProperties {
  switch (prefs.preset) {
    case "left":
      return { left: 12, top: 72 }
    case "right":
      return { right: 14, top: "50%", transform: "translateY(-50%)" }
    case "top":
      return { top: 64, left: "50%", transform: "translateX(-50%)" }
    case "bottom":
      return { bottom: 12, left: "50%", transform: "translateX(-50%)" }
    case "free": {
      const x = Math.max(8, Math.min(prefs.freePos.x, window.innerWidth - 80))
      const y = Math.max(60, Math.min(prefs.freePos.y, window.innerHeight - 80))
      return { left: x, top: y }
    }
  }
}

function flyoutSide(prefs: DockPreferences): FlyoutSide {
  switch (prefs.preset) {
    case "right":
      return "beside-left"
    case "top":
      return "below"
    case "bottom":
      return "above"
    default:
      return "beside-right"
  }
}

function tooltipSide(prefs: DockPreferences): TooltipAnchor["side"] {
  switch (prefs.preset) {
    case "right":
      return "left"
    case "top":
      return "bottom"
    case "bottom":
      return "top"
    default:
      return "right"
  }
}

export function FloatingDock({
  items,
  embeddedMobile,
  onNavigate,
}: {
  items: DockItemDef[]
  embeddedMobile?: boolean
  onNavigate: () => void
}) {
  const [prefs, setPrefs] = useState<DockPreferences>(loadDockPrefs)
  const [dragging, setDragging] = useState(false)
  const [dragPos, setDragPos] = useState({ x: 0, y: 0 })
  const [snapCandidate, setSnapCandidate] = useState<DockPreset | null>(null)
  const [studioOpen, setStudioOpen] = useState(false)
  const [hoverItem, setHoverItem] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [openFlyout, setOpenFlyout] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [studioRect, setStudioRect] = useState<DOMRect | null>(null)
  const [pinnedFlyout, setPinnedFlyout] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)

  const dockRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const dragOffset = useRef({ x: 0, y: 0 })
  const movedRef = useRef(false)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const update = useCallback((patch: Partial<DockPreferences>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch }
      saveDockPrefs(next)
      return next
    })
  }, [])

  const orderedItems = prefs.itemOrder.length
    ? [...items].sort(
        (a, b) =>
          (prefs.itemOrder.indexOf(a.id) === -1 ? 99 : prefs.itemOrder.indexOf(a.id)) -
          (prefs.itemOrder.indexOf(b.id) === -1 ? 99 : prefs.itemOrder.indexOf(b.id))
      )
    : items

  /* ---------- flyout hover intent ---------- */
  const openTimers = (id: string, rect: DOMRect) => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    hoverTimer.current = setTimeout(() => setOpenFlyout({ id, rect }), 85)
  }
  const closeTimers = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    closeTimer.current = setTimeout(() => {
      setOpenFlyout((cur) => (cur && cur.id === pinnedFlyout ? cur : null))
    }, 220)
  }

  useEffect(
    () => () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
      if (closeTimer.current) clearTimeout(closeTimer.current)
    },
    []
  )

  /* ---------- dock dragging ---------- */
  const onGripPointerDown = (e: React.PointerEvent) => {
    if (embeddedMobile) return
    movedRef.current = false
    const rect = dockRef.current?.getBoundingClientRect()
    dragOffset.current = rect
      ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
      : { x: 24, y: 24 }
    setDragPos({ x: rect?.left ?? e.clientX, y: rect?.top ?? e.clientY })
    setDragging(true)
    setStudioOpen(false)
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }

  const onGripPointerMove = (e: React.PointerEvent) => {
    if (!dragging) return
    movedRef.current = true
    const x = e.clientX - dragOffset.current.x
    const y = e.clientY - dragOffset.current.y
    setDragPos({ x, y })
    const { innerWidth: w, innerHeight: h } = window
    if (x < SNAP_DIST) setSnapCandidate("left")
    else if (x + (dockRef.current?.offsetWidth ?? 64) > w - SNAP_DIST) setSnapCandidate("right")
    else if (y < SNAP_DIST + 56) setSnapCandidate("top")
    else if (y + (dockRef.current?.offsetHeight ?? 64) > h - SNAP_DIST) setSnapCandidate("bottom")
    else setSnapCandidate(null)
  }

  const onGripPointerUp = () => {
    if (!dragging) return
    setDragging(false)
    if (!movedRef.current) {
      if (!studioOpen && dockRef.current) {
        setStudioRect(dockRef.current.getBoundingClientRect())
      }
      setStudioOpen((o) => !o)
      return
    }
    if (snapCandidate) {
      update({
        preset: snapCandidate,
        orientation:
          snapCandidate === "left" || snapCandidate === "right" ? "vertical" : "horizontal",
      })
    } else {
      update({
        preset: "free",
        freePos: {
          x: Math.max(8, Math.min(dragPos.x, window.innerWidth - 80)),
          y: Math.max(60, Math.min(dragPos.y, window.innerHeight - 140)),
        },
      })
    }
    setSnapCandidate(null)
  }

  /* ---------- item reorder ---------- */
  const onItemDrop = (targetId: string) => {
    if (!draggedId || draggedId === targetId) return
    const order = orderedItems.map((i) => i.id)
    const from = order.indexOf(draggedId)
    const to = order.indexOf(targetId)
    order.splice(to, 0, order.splice(from, 1)[0])
    update({ itemOrder: order })
    setDraggedId(null)
    setDragOverId(null)
  }

  const transpose = () =>
    update({ orientation: prefs.orientation === "vertical" ? "horizontal" : "vertical" })

  const vertical = prefs.orientation === "vertical"
  const activeItem = items.find((i) => i.active)

  /* ---------- embedded (mobile drawer) ---------- */
  if (embeddedMobile) {
    return (
      <nav className="flex flex-col gap-1 p-2" aria-label="Primary">
        {items.map((item) => (
          <button
            key={item.id}
            onClick={() => {
              item.onSelect()
              onNavigate()
            }}
            className={cn(
              "hrfna-dock-item flex h-11 items-center gap-3 rounded-2xl px-3 text-left",
              item.active && "hrfna-dock-item--active"
            )}
          >
            {item.icon(item.active)}
            <span className="text-sm font-medium">{item.label}</span>
            {item.statusDot && (
              <span
                className={cn(
                  "ml-auto h-2 w-2 rounded-full ring-2 ring-card",
                  item.statusDot === "busy" ? "animate-pulse bg-signal" : "bg-sky-500"
                )}
              />
            )}
          </button>
        ))}
      </nav>
    )
  }

  const style: React.CSSProperties = dragging
    ? { left: dragPos.x, top: dragPos.y, zIndex: 45 }
    : { ...presetStyle(prefs), zIndex: 45 }

  /* ---------- minimized orb ---------- */
  if (prefs.minimized) {
    return (
      <div
        ref={dockRef}
        style={style}
        className={cn("hrfna-glass fixed flex items-center gap-1.5 rounded-full p-1.5", dragging && "hrfna-glass--dragging")}
      >
        <button
          className="flex h-8 w-8 cursor-grab items-center justify-center rounded-full text-muted-foreground hover:text-foreground active:cursor-grabbing"
          onPointerDown={onGripPointerDown}
          onPointerMove={onGripPointerMove}
          onPointerUp={onGripPointerUp}
          onDoubleClick={transpose}
          title="Drag to move · double-click to transpose"
          aria-label="Dock grip"
        >
          {vertical ? <GripVertical size={15} /> : <GripHorizontal size={15} />}
        </button>
        {activeItem && (
          <button
            className="hrfna-dock-item hrfna-dock-item--active flex h-9 w-9 items-center justify-center rounded-full"
            onClick={() => update({ minimized: false })}
            title={activeItem.label}
            aria-label={activeItem.label}
          >
            {activeItem.icon(true)}
          </button>
        )}
        <button
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
          onClick={() => update({ minimized: false })}
          title="Expand dock"
          aria-label="Expand dock"
        >
          <Rows3 size={14} />
        </button>
        {dragging && snapCandidate && <SnapPreview candidate={snapCandidate} />}
      </div>
    )
  }

  return (
    <>
      <div
        ref={dockRef}
        style={style}
        className={cn(
          "hrfna-glass fixed flex items-center gap-1.5 rounded-[26px]",
          vertical ? "flex-col px-2 py-2.5" : "flex-row px-3 py-2",
          dragging && "hrfna-glass--dragging"
        )}
      >
        <button
          className={cn(
            "flex cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:text-foreground active:cursor-grabbing",
            vertical ? "h-5 w-9" : "h-9 w-5"
          )}
          onPointerDown={onGripPointerDown}
          onPointerMove={onGripPointerMove}
          onPointerUp={onGripPointerUp}
          onDoubleClick={transpose}
          title="Drag to move · click for Dock Studio · double-click to transpose"
          aria-label="Dock grip"
        >
          {vertical ? <GripHorizontal size={15} /> : <GripVertical size={15} />}
        </button>

        <nav className={cn("flex items-center gap-1.5", vertical ? "flex-col" : "flex-row")} aria-label="Primary">
          {orderedItems.map((item) => (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[item.id] = el
              }}
              draggable
              onDragStart={(e) => {
                setDraggedId(item.id)
                e.dataTransfer.effectAllowed = "move"
              }}
              onDragEnd={() => {
                setDraggedId(null)
                setDragOverId(null)
              }}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOverId(item.id)
              }}
              onDrop={(e) => {
                e.preventDefault()
                onItemDrop(item.id)
              }}
              onClick={() => {
                item.onSelect()
                const el = itemRefs.current[item.id]
                if (item.flyout && el) {
                  setPinnedFlyout((cur) => (cur === item.id ? null : item.id))
                  setOpenFlyout((cur) =>
                    cur?.id === item.id ? null : { id: item.id, rect: el.getBoundingClientRect() }
                  )
                }
              }}
              onMouseEnter={() => {
                const el = itemRefs.current[item.id]
                if (!el) return
                const rect = el.getBoundingClientRect()
                setHoverItem({ id: item.id, rect })
                if (item.flyout) openTimers(item.id, rect)
              }}
              onMouseLeave={() => {
                setHoverItem(null)
                if (item.flyout) closeTimers()
              }}
              className={cn(
                "hrfna-dock-item flex h-11 w-11 items-center justify-center rounded-2xl",
                item.active && "hrfna-dock-item--active",
                draggedId === item.id && "opacity-45",
                dragOverId === item.id &&
                  draggedId !== item.id &&
                  "ring-2 ring-primary/70 ring-offset-2 ring-offset-card"
              )}
              aria-label={item.label}
              aria-current={item.active ? "page" : undefined}
            >
              {item.icon(item.active)}
              {item.statusDot && (
                <span
                  className={cn(
                    "absolute top-1 right-1 h-2 w-2 rounded-full ring-2 ring-card",
                    item.statusDot === "busy" ? "animate-pulse bg-signal" : "bg-sky-500"
                  )}
                />
              )}
            </button>
          ))}
        </nav>

        <div className={cn("bg-border/70", vertical ? "h-px w-7" : "h-6 w-px")} />

        <div className={cn("flex items-center gap-1.5", vertical ? "flex-col" : "flex-row")}>
          <button
            className="hrfna-dock-item flex h-7 w-7 items-center justify-center rounded-xl"
            onClick={transpose}
            title="Transpose dock"
            aria-label="Transpose dock"
          >
            {vertical ? <Columns3 size={14} /> : <Rows3 size={14} />}
          </button>
          <button
            className="hrfna-dock-item flex h-7 w-7 items-center justify-center rounded-xl"
            onClick={() => update({ minimized: true })}
            title="Minimize dock"
            aria-label="Minimize dock"
          >
            <Minus size={14} />
          </button>
        </div>
      </div>

      {dragging && snapCandidate && <SnapPreview candidate={snapCandidate} />}

      {hoverItem && !dragging && !openFlyout && (
        <TooltipPill
          anchor={{ rect: hoverItem.rect, side: tooltipSide(prefs) }}
          label={items.find((i) => i.id === hoverItem.id)?.label ?? ""}
          shortcut={items.find((i) => i.id === hoverItem.id)?.shortcut}
          subtitle={items.find((i) => i.id === hoverItem.id)?.subtitle}
        />
      )}

      {orderedItems.map(
        (item) =>
          item.flyout &&
          openFlyout?.id === item.id && (
            <Flyout
              key={item.id}
              anchorRect={openFlyout.rect}
              open
              pinned={pinnedFlyout === item.id}
              side={flyoutSide(prefs)}
              onMouseEnter={() => {
                if (closeTimer.current) clearTimeout(closeTimer.current)
                if (hoverTimer.current) clearTimeout(hoverTimer.current)
              }}
              onMouseLeave={closeTimers}
              onClose={() => {
                setOpenFlyout(null)
                setPinnedFlyout(null)
              }}
            >
              {item.flyout}
            </Flyout>
          )
      )}

      {studioOpen && studioRect && (
        <DockStudio
          prefs={prefs}
          anchorRect={studioRect}
          onUpdate={update}
          onClose={() => setStudioOpen(false)}
        />
      )}
    </>
  )
}

function SnapPreview({ candidate }: { candidate: DockPreset }) {
  const base =
    "pointer-events-none fixed z-40 rounded-[26px] border-2 border-dashed border-signal/70 bg-signal/10"
  const style: React.CSSProperties =
    candidate === "left"
      ? { left: 8, top: 68, width: 68, height: "60vh" }
      : candidate === "right"
        ? { right: 8, top: "20vh", width: 68, height: "60vh" }
        : candidate === "top"
          ? { top: 60, left: "30vw", height: 60, right: "30vw" }
          : { bottom: 8, left: "30vw", height: 60, right: "30vw" }
  return createPortal(<div className={base} style={style} />, document.body)
}

function DockStudio({
  prefs,
  anchorRect,
  onUpdate,
  onClose,
}: {
  prefs: DockPreferences
  anchorRect: DOMRect
  onUpdate: (p: Partial<DockPreferences>) => void
  onClose: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    const onDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) onClose()
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onDown)
    }
  }, [onClose])

  const side = prefs.preset === "right" || prefs.preset === "top" ? "beside-left" : "beside-right"
  const style: React.CSSProperties =
    side === "beside-right"
      ? { position: "fixed", left: anchorRect.right + 10, top: Math.max(12, anchorRect.top), zIndex: 46 }
      : { position: "fixed", right: window.innerWidth - anchorRect.left + 10, top: Math.max(12, anchorRect.top), zIndex: 46 }

  const presets: { id: DockPreset; label: string }[] = [
    { id: "left", label: "Left" },
    { id: "right", label: "Right" },
    { id: "top", label: "Top" },
    { id: "bottom", label: "Bottom" },
  ]

  return createPortal(
    <div
      ref={panelRef}
      style={style}
      className="hrfna-menu w-60 rounded-2xl border border-border/80 bg-card/95 p-3 shadow-2xl backdrop-blur-xl"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider">Dock Studio</span>
        <button
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={onClose}
          aria-label="Close Dock Studio"
        >
          <X size={13} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {presets.map((p) => (
          <button
            key={p.id}
            onClick={() =>
              onUpdate({
                preset: p.id,
                orientation: p.id === "left" || p.id === "right" ? "vertical" : "horizontal",
              })
            }
            className={cn(
              "rounded-xl border px-2 py-2 text-xs font-medium transition-colors",
              prefs.preset === p.id
                ? "border-signal/60 bg-signal/15 text-foreground"
                : "border-border/70 text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-col gap-1">
        <button
          className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={() =>
            onUpdate({ orientation: prefs.orientation === "vertical" ? "horizontal" : "vertical" })
          }
        >
          {prefs.orientation === "vertical" ? <Columns3 size={13} /> : <Rows3 size={13} />}
          Transpose
        </button>
        <button
          className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={() => {
            onUpdate({ minimized: true })
            onClose()
          }}
        >
          <Minus size={13} />
          Minimize
        </button>
        <button
          className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={() => {
            onUpdate({ ...loadDockPrefs(), ...DEFAULT_PREFS })
            onClose()
          }}
        >
          <RotateCcw size={13} />
          Reset
        </button>
      </div>
    </div>,
    document.body
  )
}
