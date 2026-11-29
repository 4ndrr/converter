// Light / dark / system. Sets the .dark class on <html> (shadcn convention) and remembers the choice.
// index.html already applies the theme before React loads, so there's no flash.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type Theme = 'light' | 'dark' | 'system'
type Ctx = { theme: Theme; resolvedTheme: 'light' | 'dark'; setTheme: (t: string) => void }
const ThemeCtx = createContext<Ctx | null>(null)
const KEY = 'theme'
const media = matchMedia('(prefers-color-scheme: dark)')

function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch { /* ignore */ }
  return 'system'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readTheme)
  const [systemDark, setSystemDark] = useState(media.matches)

  useEffect(() => {
    const on = () => setSystemDark(media.matches)
    media.addEventListener('change', on)
    return () => media.removeEventListener('change', on)
  }, [])

  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolvedTheme === 'dark')
    root.style.colorScheme = resolvedTheme
  }, [resolvedTheme])

  const value = useMemo<Ctx>(() => ({
    theme,
    resolvedTheme,
    setTheme: (t) => {
      if (t !== 'light' && t !== 'dark' && t !== 'system') return
      setThemeState(t)
      try { localStorage.setItem(KEY, t) } catch { /* ignore */ }
    },
  }), [theme, resolvedTheme])

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>
}

export function useTheme() {
  const v = useContext(ThemeCtx)
  if (!v) throw new Error('useTheme must be used inside ThemeProvider')
  return v
}
