import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/lib/i18n'

export type Signature = { url: string; aspect: number }

const SIG_KEY = 'converter-signature'

export function loadSavedSignature(): Signature | null {
  try {
    const s = JSON.parse(localStorage.getItem(SIG_KEY) || 'null')
    return s && typeof s.url === 'string' && s.url.startsWith('data:image/png') && s.aspect > 0 ? s : null
  } catch { return null }
}

/** Crops the canvas to what was drawn (plus a small margin) and returns it as a PNG. */
function cropToInk(c: HTMLCanvasElement): Signature | null {
  const g = c.getContext('2d')!
  const { data, width, height } = g.getImageData(0, 0, c.width, c.height)
  let x0 = width, y0 = height, x1 = -1, y1 = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  const pad = Math.round(c.width * 0.01)
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad)
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad)
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1
  out.height = y1 - y0 + 1
  out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height)
  return { url: out.toDataURL('image/png'), aspect: out.width / out.height }
}

export function SignaturePad({ open, onOpenChange, onDone }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: (sig: Signature) => void
}) {
  const { t } = useI18n()
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const last = useRef<{ x: number; y: number } | null>(null)
  const [empty, setEmpty] = useState(true)
  const [remember, setRemember] = useState(true)

  // Size the drawing surface to the element (sharp on retina) whenever the dialog opens.
  useEffect(() => {
    if (!open) return
    setEmpty(true)
    const id = requestAnimationFrame(() => {
      const c = canvas.current
      if (!c) return
      const r = c.getBoundingClientRect()
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      c.width = Math.round(r.width * dpr)
      c.height = Math.round(r.height * dpr)
      const g = c.getContext('2d')!
      g.scale(dpr, dpr)
      g.lineCap = g.lineJoin = 'round'
      g.lineWidth = 2.4
      g.strokeStyle = '#0f172a'
    })
    return () => cancelAnimationFrame(id)
  }, [open])

  const point = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = point(e)
    last.current = p
    const g = e.currentTarget.getContext('2d')!
    g.beginPath()
    g.arc(p.x, p.y, g.lineWidth / 2, 0, Math.PI * 2)
    g.fillStyle = g.strokeStyle
    g.fill()
    setEmpty(false)
  }
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return
    const g = e.currentTarget.getContext('2d')!
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]
    const r = e.currentTarget.getBoundingClientRect()
    for (const ev of events) {
      const p = { x: ev.clientX - r.left, y: ev.clientY - r.top }
      g.beginPath()
      g.moveTo(last.current.x, last.current.y)
      g.lineTo(p.x, p.y)
      g.stroke()
      last.current = p
    }
  }
  const up = () => { last.current = null }

  const clear = () => {
    const c = canvas.current
    if (!c) return
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    setEmpty(true)
  }

  const use = () => {
    const sig = canvas.current && cropToInk(canvas.current)
    if (!sig) return
    try {
      if (remember) localStorage.setItem(SIG_KEY, JSON.stringify(sig))
      else localStorage.removeItem(SIG_KEY)
    } catch { /* storage full or blocked: just don't remember */ }
    onDone(sig)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('signTitle')}</DialogTitle>
          <DialogDescription>{t('signHint')}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <canvas
            ref={canvas}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            className="h-48 w-full cursor-crosshair touch-none rounded-lg border bg-white"
          />
          <div className="pointer-events-none absolute inset-x-8 bottom-10 border-b border-dashed border-slate-300" />
        </div>
        <DialogFooter className="justify-between">
          <div className="flex items-center gap-2">
            <Switch id="remember-sig" checked={remember} onCheckedChange={setRemember} />
            <Label htmlFor="remember-sig" className="font-normal">{t('rememberSig')}</Label>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={clear} disabled={empty}>{t('clear')}</Button>
            <Button size="sm" onClick={use} disabled={empty}>{t('useSignature')}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
