import { ChevronDown, LogOut, Moon, PanelLeft, Sun } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { useTheme } from "../providers/theme-provider"
import { Avatar } from "./ui/avatar"

export function AppMark() {
  return <span className="text-sm font-semibold tracking-tight text-foreground">AIFlowPilot</span>
}

export function Header({ onMenu }: { onMenu: () => void }) {
  return (
    <header className="sticky top-0 z-30 flex h-14 w-full items-center gap-2 border-b bg-background/80 px-3 backdrop-blur sm:px-5 dark:bg-background/90">
      <button
        className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
        onClick={onMenu}
        aria-label="Open navigation"
      >
        <PanelLeft size={17} />
      </button>
      <AppMark />
      <div className="ml-auto">
        <ProfilePill />
      </div>
    </header>
  )
}

function ProfilePill() {
  const { theme, toggle } = useTheme()
  const [open, setOpen] = useState(false)
  const [menuRect, setMenuRect] = useState<DOMRect | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    const onDown = (e: PointerEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        !btnRef.current?.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onDown)
    }
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        onClick={() => {
          if (!open && btnRef.current) setMenuRect(btnRef.current.getBoundingClientRect())
          setOpen((o) => !o)
        }}
        className="flex items-center gap-2 rounded-full border border-border/70 bg-card/80 py-1 pr-2 pl-1 transition-colors hover:bg-accent"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Avatar>OP</Avatar>
        <span className="hidden text-left sm:block">
          <span className="block text-xs font-semibold leading-tight">Ops Pilot</span>
          <span className="block text-[10px] leading-tight text-muted-foreground">on-call</span>
        </span>
        <ChevronDown size={13} className="text-muted-foreground" />
      </button>
      {open &&
        menuRect &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: "fixed", top: menuRect.bottom + 8, right: window.innerWidth - menuRect.right, zIndex: 50 }}
            className="hrfna-menu w-48 rounded-2xl border border-border/80 bg-card/95 p-1.5 shadow-2xl backdrop-blur-xl"
          >
            <button
              role="menuitem"
              onClick={toggle}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium hover:bg-accent"
            >
              {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>
            <button
              role="menuitem"
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <LogOut size={14} />
              Sign out
            </button>
          </div>,
          document.body
        )}
    </>
  )
}
