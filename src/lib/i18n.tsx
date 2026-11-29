import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { LANGS, STRINGS } from './strings'

export { LANGS }
export type TFn = (key: string, vars?: Record<string, string | number>) => string

type I18n = { lang: string; setLang: (l: string) => void; t: TFn }
const Ctx = createContext<I18n | null>(null)
const KEY = 'converter-lang'

function initialLang() {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved && STRINGS[saved]) return saved
  } catch { /* no storage: default to English */ }
  return 'en'
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState(initialLang)
  const setLang = useCallback((l: string) => {
    if (!STRINGS[l]) return
    setLangState(l)
    try { localStorage.setItem(KEY, l) } catch { /* ignore */ }
  }, [])
  const t = useCallback<TFn>((key, vars = {}) => {
    const s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key
    return s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''))
  }, [lang])
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useI18n must be used inside I18nProvider')
  return v
}
