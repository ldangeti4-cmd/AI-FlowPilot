import { createContext, useCallback, useContext, useEffect, useState } from "react"

type Theme = "light" | "dark"

const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({
  theme: "light",
  toggle: () => {},
})

const STORAGE_KEY = "hrfna.theme"

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === "light" || saved === "dark") return saved
    return "light"
  })

  useEffect(() => {
    const root = document.documentElement
    if (!prefersReducedMotion()) {
      root.classList.add("theme-transitioning")
      const t = setTimeout(() => root.classList.remove("theme-transitioning"), 260)
      root.classList.toggle("dark", theme === "dark")
      localStorage.setItem(STORAGE_KEY, theme)
      return () => clearTimeout(t)
    }
    root.classList.toggle("dark", theme === "dark")
    localStorage.setItem(STORAGE_KEY, theme)
  }, [theme])

  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), [])

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>
}

export const useTheme = () => useContext(ThemeContext)
