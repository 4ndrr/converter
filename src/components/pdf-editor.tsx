import { useEffect, useRef, useState, type ComponentProps, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ChevronLeftIcon, ChevronRightIcon, LayoutGridIcon, Loader2Icon, PenLineIcon, RotateCcwIcon, RotateCwIcon, SignatureIcon, Trash2Icon, Undo2Icon, XIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { SignaturePad, loadSavedSignature, type Signature } from '@/components/signature-pad'
import { TouchTooltip } from '@/components/touch-tooltip'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { buildEditedPdf, pdfjs } from '@/lib/engine'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** A signature placed on a page; fractions of the page as shown (u/v = left/top edge, w = width). */
type Stamp = { id: number; u: number; v: number; w: number }
type Page = { key: number; index: number; rotate: number; deleted: boolean; stamps: Stamp[] }
/** Rendered thumbnail; w/h in points with the PDF's own rotation already applied, rot = that rotation. */
type Thumb = { url: string; w: number; h: number; rot: number }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PdfDoc = any

const THUMB_PX = 320
const CELL = 3 / 4 // width / height of a thumbnail cell
let nextStamp = 1

const turned = (deg: number) => Math.abs(deg / 90) % 2 === 1
/** Width/height of a page as shown after the extra rotation. */
const shownAspect = (th: Thumb, rotate: number) => (turned(rotate) ? th.h / th.w : th.w / th.h)
/** Scale that keeps a CSS-rotated thumbnail inside its cell. */
function fitScale(th: Thumb, rotate: number) {
  if (!turned(rotate)) return 1
  const r = th.w / th.h
  const [w, h] = r > CELL ? [CELL, CELL / r] : [r, 1]
  return Math.min(1, CELL / h, 1 / w)
}

async function renderPage(doc: PdfDoc, n: number, maxPx: number, rotation?: number) {
  const page = await doc.getPage(n)
  const base = page.getViewport({ scale: 1 })
  const vp = page.getViewport({ scale: maxPx / Math.max(base.width, base.height), rotation: rotation ?? page.rotate })
  const c = document.createElement('canvas')
  c.width = Math.ceil(vp.width)
  c.height = Math.ceil(vp.height)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  await page.render({ canvasContext: g, viewport: vp }).promise
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('render'))), 'image/jpeg', 0.85))
  c.width = c.height = 0
  return { url: URL.createObjectURL(blob), w: base.width, h: base.height, rot: page.rotate as number }
}

function dataUrlBytes(url: string) {
  const bin = atob(url.slice(url.indexOf(',') + 1))
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
}

export function PdfEditor({ file, name, onClose, onSave }: {
  file: File | null
  name: string
  onClose: () => void
  onSave: (blob: Blob) => void
}) {
  const { t } = useI18n()
  const [pages, setPages] = useState<Page[]>([])
  const [thumbs, setThumbs] = useState<Record<number, Thumb>>({})
  const [focus, setFocus] = useState<number | null>(null)
  const [big, setBig] = useState<{ key: number; rotate: number; url: string } | null>(null)
  const [signature, setSignature] = useState<Signature | null>(loadSavedSignature)
  const [padOpen, setPadOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const docRef = useRef<PdfDoc>(null)
  const dragKey = useRef<number | null>(null)
  const surface = useRef<HTMLDivElement | null>(null)

  // ---------- Load the PDF and render thumbnails one by one ----------
  useEffect(() => {
    if (!file) return
    let cancelled = false
    const urls: string[] = []
    let doc: PdfDoc = null
    setPages([]); setThumbs({}); setFocus(null); setBig(null)
    ;(async () => {
      const lib = await pdfjs()
      doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
      if (cancelled) { doc.destroy(); return }
      docRef.current = doc
      setPages(Array.from({ length: doc.numPages }, (_, i) => ({ key: i, index: i, rotate: 0, deleted: false, stamps: [] })))
      for (let i = 0; i < doc.numPages && !cancelled; i++) {
        const th = await renderPage(doc, i + 1, THUMB_PX)
        urls.push(th.url)
        if (!cancelled) setThumbs((m) => ({ ...m, [i]: th }))
      }
    })().catch((e) => {
      if (cancelled) return
      console.error(e)
      toast.error((e as Error).message || t('failed'))
      onClose()
    })
    return () => {
      cancelled = true
      urls.forEach((u) => URL.revokeObjectURL(u))
      docRef.current = null
      doc?.destroy()
    }
  }, [file]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Large render of the focused page (with its rotation) ----------
  const focused = pages.find((p) => p.key === focus)
  const focusedThumb = focused ? thumbs[focused.index] : undefined
  useEffect(() => {
    if (!focused || !focusedThumb || !docRef.current) return
    let cancelled = false
    let url = ''
    const px = Math.min(1800, Math.max(900, window.innerHeight * (window.devicePixelRatio || 1)))
    renderPage(docRef.current, focused.index + 1, px, (focusedThumb.rot + focused.rotate) % 360)
      .then((r) => {
        url = r.url
        if (cancelled) URL.revokeObjectURL(url)
        else setBig({ key: focused.key, rotate: focused.rotate, url })
      })
      .catch(console.error)
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [focused?.key, focused?.rotate, focusedThumb]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Page operations ----------
  const update = (key: number, fn: (p: Page) => Page) => setPages((list) => list.map((p) => (p.key === key ? fn(p) : p)))
  const rotate = (key: number, deg: number) => update(key, (p) => ({ ...p, rotate: (p.rotate + deg + 360) % 360 }))
  const toggleDelete = (key: number) => update(key, (p) => ({ ...p, deleted: !p.deleted }))
  const move = (key: number, to: number) => setPages((list) => {
    const from = list.findIndex((p) => p.key === key)
    if (from < 0 || to < 0 || to >= list.length || from === to) return list
    const next = [...list]
    next.splice(to, 0, next.splice(from, 1)[0])
    return next
  })

  const kept = pages.filter((p) => !p.deleted)
  const visible = kept // the page view steps through the pages that will be saved
  const focusIdx = visible.findIndex((p) => p.key === focus)

  // ---------- Signatures ----------
  const stampHeight = (w: number, page: Page) => {
    const th = thumbs[page.index]
    return th && signature ? (w * shownAspect(th, page.rotate)) / signature.aspect : 0.1
  }
  const addStamp = (sig: Signature | null = signature) => {
    if (!focused) return
    if (!sig) { setPadOpen(true); return }
    const th = thumbs[focused.index]
    const w = 0.3
    const h = th ? (w * shownAspect(th, focused.rotate)) / sig.aspect : 0.1
    update(focused.key, (p) => ({ ...p, stamps: [...p.stamps, { id: nextStamp++, u: 0.62, v: Math.max(0, 0.86 - h), w }] }))
  }
  const onSignature = (sig: Signature) => {
    setSignature(sig)
    setPadOpen(false)
    if (focused && !focused.stamps.length) addStamp(sig)
  }

  /** Drags a stamp (mode "move") or its corner (mode "size"); positions are fractions of the page surface. */
  const startDrag = (e: ReactPointerEvent, stamp: Stamp, mode: 'move' | 'size') => {
    if (!focused || !surface.current) return
    e.preventDefault()
    e.stopPropagation()
    const rect = surface.current.getBoundingClientRect()
    const page = focused
    const start = { x: e.clientX, y: e.clientY, ...stamp }
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const onMove = (ev: PointerEvent) => {
      const du = (ev.clientX - start.x) / rect.width
      const dv = (ev.clientY - start.y) / rect.height
      update(page.key, (p) => ({
        ...p,
        stamps: p.stamps.map((s) => {
          if (s.id !== stamp.id) return s
          if (mode === 'size') {
            let w = Math.max(0.06, Math.min(1 - start.u, start.w + du))
            const h = stampHeight(w, p)
            if (start.v + h > 1) w = (w * (1 - start.v)) / h
            return { ...s, w }
          }
          const h = stampHeight(start.w, p)
          return { ...s, u: Math.max(0, Math.min(1 - start.w, start.u + du)), v: Math.max(0, Math.min(1 - h, start.v + dv)) }
        }),
      }))
    }
    const onUp = () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
  }

  // ---------- Saving ----------
  const save = async () => {
    if (!file || !kept.length) return
    setSaving(true)
    try {
      const sig = signature ? { png: dataUrlBytes(signature.url), aspect: signature.aspect } : null
      const blob = await buildEditedPdf(file, kept.map((p) => ({ index: p.index, rotate: p.rotate, stamps: p.stamps })), sig)
      onSave(blob)
    } catch (e) {
      console.error(e)
      toast.error((e as Error).message || t('failed'))
    } finally {
      setSaving(false)
    }
  }

  // Internal drags (reordering) must not reach the page-wide file drop handler.
  const stopDrag = (e: DragEvent) => { if (dragKey.current != null) { e.preventDefault(); e.stopPropagation() } }

  const loading = file != null && pages.length === 0
  const total = pages.length

  return (
    <>
      <Dialog open={file != null} onOpenChange={(o) => { if (!o && !saving) onClose() }}>
        <DialogContent
          className="h-[min(92svh,60rem)] max-w-5xl gap-0 p-0"
          onDragEnter={stopDrag}
          onDragOver={stopDrag}
          onDragLeave={stopDrag}
          onDrop={stopDrag}
          aria-describedby={undefined}
        >
          <div className="flex items-center gap-2 border-b px-4 py-3">
            {focused ? (
              <Button variant="ghost" size="sm" onClick={() => setFocus(null)}><LayoutGridIcon />{t('backToPages')}</Button>
            ) : (
              <div className="min-w-0">
                <DialogTitle className="truncate">{t('editPages')}</DialogTitle>
                <DialogDescription className="mt-1 truncate text-xs">{name}</DialogDescription>
              </div>
            )}
            {focused && <DialogTitle className="sr-only">{t('editPages')}</DialogTitle>}
            <Button variant="ghost" size="icon-sm" className="ml-auto text-muted-foreground" aria-label={t('cancel')} onClick={onClose} disabled={saving}><XIcon /></Button>
          </div>

          <div className="min-h-0 flex-1 overflow-auto bg-muted/40">
            {loading && (
              <div className="flex h-full items-center justify-center gap-2 text-muted-foreground">
                <Loader2Icon className="size-4 animate-spin" />{t('loadingPages')}
              </div>
            )}

            {/* ---------- Overview ---------- */}
            {!loading && !focused && (
              <div className="p-4">
                <p className="mb-4 text-xs text-muted-foreground">{t('editorHint')}</p>
                <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {pages.map((p, i) => {
                    const th = thumbs[p.index]
                    return (
                      <li
                        key={p.key}
                        draggable={!p.deleted}
                        onDragStart={(e) => {
                          dragKey.current = p.key
                          e.dataTransfer.effectAllowed = 'move'
                          e.dataTransfer.setData('text/plain', String(p.key))
                        }}
                        onDragOver={(e) => {
                          if (dragKey.current == null) return
                          e.preventDefault()
                          if (dragKey.current !== p.key) move(dragKey.current, i)
                        }}
                        onDragEnd={() => { dragKey.current = null }}
                        className="group flex flex-col gap-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => !p.deleted && setFocus(p.key)}
                          disabled={p.deleted}
                          aria-label={t('pageN', { n: p.index + 1 })}
                          className={cn(
                            'relative flex aspect-[3/4] cursor-grab items-center justify-center overflow-hidden rounded-lg border bg-background p-2 shadow-xs transition outline-none active:cursor-grabbing',
                            'hover:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
                            p.deleted && 'cursor-default opacity-35',
                          )}
                        >
                          {th
                            ? <img
                                src={th.url}
                                alt=""
                                draggable={false}
                                className="max-h-full max-w-full shadow-sm ring-1 ring-black/5 transition-transform duration-200"
                                style={{ transform: `rotate(${p.rotate}deg) scale(${fitScale(th, p.rotate)})` }}
                              />
                            : <Loader2Icon className="size-4 animate-spin text-muted-foreground" />}
                          {p.stamps.length > 0 && !p.deleted && (
                            <span className="absolute right-1.5 bottom-1.5 flex items-center gap-0.5 rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground">
                              <PenLineIcon className="size-3" />{p.stamps.length > 1 ? p.stamps.length : ''}
                            </span>
                          )}
                        </button>
                        <div className="flex items-center justify-between gap-1">
                          <span className="pl-0.5 text-xs text-muted-foreground tabular-nums">{p.index + 1}</span>
                          <div className="flex items-center opacity-70 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                            {p.deleted ? (
                              <ToolButton label={t('restorePage')} onClick={() => toggleDelete(p.key)}><Undo2Icon /></ToolButton>
                            ) : (
                              <>
                                <ToolButton label={t('moveLeft')} onClick={() => move(p.key, i - 1)} disabled={i === 0} className="max-sm:hidden"><ChevronLeftIcon /></ToolButton>
                                <ToolButton label={t('rotateLeft')} onClick={() => rotate(p.key, -90)}><RotateCcwIcon /></ToolButton>
                                <ToolButton label={t('rotateRight')} onClick={() => rotate(p.key, 90)}><RotateCwIcon /></ToolButton>
                                <ToolButton label={t('deletePage')} onClick={() => toggleDelete(p.key)}><Trash2Icon /></ToolButton>
                                <ToolButton label={t('moveRight')} onClick={() => move(p.key, i + 1)} disabled={i === pages.length - 1} className="max-sm:hidden"><ChevronRightIcon /></ToolButton>
                              </>
                            )}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {/* ---------- Single page: place signatures ---------- */}
            {focused && (
              <div className="flex min-h-full flex-col items-center gap-3 p-4">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button variant="outline" size="icon-sm" aria-label={t('prevPage')} disabled={focusIdx <= 0} onClick={() => setFocus(visible[focusIdx - 1].key)}><ChevronLeftIcon /></Button>
                  <span className="min-w-20 text-center text-xs text-muted-foreground tabular-nums">{focusIdx + 1} / {visible.length}</span>
                  <Button variant="outline" size="icon-sm" aria-label={t('nextPage')} disabled={focusIdx >= visible.length - 1} onClick={() => setFocus(visible[focusIdx + 1].key)}><ChevronRightIcon /></Button>
                  <span className="mx-1 h-5 w-px bg-border" />
                  <Button variant="outline" size="icon-sm" aria-label={t('rotateLeft')} onClick={() => rotate(focused.key, -90)}><RotateCcwIcon /></Button>
                  <Button variant="outline" size="icon-sm" aria-label={t('rotateRight')} onClick={() => rotate(focused.key, 90)}><RotateCwIcon /></Button>
                  <span className="mx-1 h-5 w-px bg-border" />
                  <Button size="sm" onClick={() => addStamp()}><SignatureIcon />{t('addSignature')}</Button>
                  {signature && <Button variant="ghost" size="sm" onClick={() => setPadOpen(true)}>{t('newSignature')}</Button>}
                </div>
                {focused.stamps.length > 0 && <p className="text-xs text-muted-foreground">{t('stampHint')}</p>}

                {big && big.key === focused.key && big.rotate === focused.rotate ? (
                  <div ref={surface} className="relative shadow-md ring-1 ring-black/10 select-none">
                    <img src={big.url} alt={t('pageN', { n: focused.index + 1 })} draggable={false} className="block max-h-[calc(92svh-13rem)] w-auto max-w-full" />
                    {signature && focused.stamps.map((s) => (
                      <div
                        key={s.id}
                        onPointerDown={(e) => startDrag(e, s, 'move')}
                        className="group/stamp absolute cursor-move touch-none rounded-sm outline-1 outline-sky-500/0 outline-dashed hover:outline-sky-500 focus-within:outline-sky-500"
                        style={{ left: `${s.u * 100}%`, top: `${s.v * 100}%`, width: `${s.w * 100}%`, height: `${stampHeight(s.w, focused) * 100}%` }}
                      >
                        <img src={signature.url} alt="" draggable={false} className="pointer-events-none size-full" />
                        <button
                          type="button"
                          aria-label={t('removeStamp')}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => update(focused.key, (p) => ({ ...p, stamps: p.stamps.filter((x) => x.id !== s.id) }))}
                          className="absolute -top-2.5 -right-2.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background opacity-0 shadow transition-opacity group-hover/stamp:opacity-100 focus-visible:opacity-100 max-sm:opacity-100"
                        >
                          <XIcon className="size-3" />
                        </button>
                        <span
                          role="presentation"
                          title={t('resizeStamp')}
                          onPointerDown={(e) => startDrag(e, s, 'size')}
                          className="absolute -right-1.5 -bottom-1.5 size-3.5 cursor-nwse-resize rounded-sm border-2 border-sky-500 bg-white opacity-0 transition-opacity group-hover/stamp:opacity-100 max-sm:opacity-100"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-1 items-center gap-2 text-muted-foreground"><Loader2Icon className="size-4 animate-spin" /></div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            <span className="text-xs text-muted-foreground tabular-nums">{total > 0 && t('pagesKept', { n: kept.length, total })}</span>
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>{t('cancel')}</Button>
              <Button size="sm" onClick={save} disabled={saving || loading || !kept.length}>
                {saving && <Loader2Icon className="animate-spin" />}{t('save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <SignaturePad open={padOpen} onOpenChange={setPadOpen} onDone={onSignature} />
    </>
  )
}

function ToolButton({ label, className, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return (
    <TouchTooltip label={label}>
      <Button variant="ghost" size="icon-xs" aria-label={label} className={cn('text-muted-foreground', className)} {...props} />
    </TouchTooltip>
  )
}
