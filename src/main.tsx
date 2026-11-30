import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { I18nProvider } from '@/lib/i18n'
import { ThemeProvider } from '@/lib/theme'
import App from './App.tsx'
import './index.css'

// Service worker (published site only): cross-origin isolation for fast video + offline use.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => {
    if (globalThis.crossOriginIsolated) return
    // First visit: this page loaded before the worker could add the isolation headers. Reload once.
    const reload = () => {
      try {
        if (sessionStorage.getItem('sw-reloaded')) return
        sessionStorage.setItem('sw-reloaded', '1')
      } catch { /* no storage: still reload once */ }
      location.reload()
    }
    if (navigator.serviceWorker.controller) reload()
    else navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true })
  }).catch(() => { /* not available (e.g. private mode): app still works, single-threaded */ })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <TooltipProvider delayDuration={300}>
          <App />
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
)
