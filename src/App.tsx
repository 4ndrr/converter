import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MonitorDownIcon, ArrowLeftRightIcon, ChevronDownIcon, FileArchiveIcon, FileStackIcon, FilmIcon, FolderArchiveIcon, ImagePlayIcon, LayersIcon, SquareIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { DropZone } from '@/components/drop-zone'
import { PdfEditor } from '@/components/pdf-editor'
import { FileRow } from '@/components/file-row'
import { LanguageSelect, ModeToggle } from '@/components/header-controls'
import { SettingsCard } from '@/components/settings-card'
import { StarButton } from '@/components/star-button'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TouchTooltip } from '@/components/touch-tooltip'
import {
  NATIVE_IMG, Cancelled, baseName, combineToPdf, convert, makeSlideshow, defaultTarget, download, extOf, fmtSize, ffmpegThreaded, killFFmpeg, kindOf, outputsFor, printHtml, zipFiles,
} from '@/lib/engine'
import { useI18n } from '@/lib/i18n'
import { targetClass, targetLabel } from '@/lib/targets'
import { notifyIfHidden, notifyPermission, requestNotifyPermission } from '@/lib/notify'
import { DEFAULT_OPTIONS, type Item, type Kind, type Options } from '@/lib/types'

const OPTS_KEY = 'converter-opts'
/** Reads saved settings; older versions stored numbers as strings, so every value is validated. */
function loadOptions(): Options {
  let saved: Record<string, unknown> = {}
  try { saved = JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') } catch { /* ignore */ }
  const num = (k: keyof Options, allowed: number[]) => {
    const v = Number(saved[k])
    return allowed.includes(v) ? v : (DEFAULT_OPTIONS[k] as number)
  }
  const q = Number(saved.imgQ)
  return {
    imgQ: Number.isFinite(q) && q >= 40 && q <= 100 ? Math.round(q) : DEFAULT_OPTIONS.imgQ,
    imgMax: num('imgMax', [0, 3840, 2048, 1600, 1080, 512, -1]),
    imgW: Number.isInteger(Number(saved.imgW)) && Number(saved.imgW) >= 0 && Number(saved.imgW) <= 10000 ? Number(saved.imgW) : DEFAULT_OPTIONS.imgW,
    imgH: Number.isInteger(Number(saved.imgH)) && Number(saved.imgH) >= 0 && Number(saved.imgH) <= 10000 ? Number(saved.imgH) : DEFAULT_OPTIONS.imgH,
    imgFit: saved.imgFit === 'contain' ? 'contain' : 'cover',
    maxKB: num('maxKB', [0, 100, 250, 500, 1000, 2000, 5000]),
    vidRes: num('vidRes', [0, 1080, 720, 480]),
    vidQ: saved.vidQ === 'high' || saved.vidQ === 'small' ? saved.vidQ : 'normal',
    audBr: num('audBr', [128, 192, 256, 320]),
    pdfDpi: num('pdfDpi', [72, 150, 300]),
    slideSec: num('slideSec', [0.5, 1, 2, 3, 5]),
    frameAt: num('frameAt', [0, 1, 3, 5, 10]),
    notify: saved.notify !== false,
  }
}
const isConvertible = (i: Item) => !!i.kind && i.kind !== 'result'
const isPending = (i: Item) => isConvertible(i) && (i.status === 'ready' || i.status === 'error')
/** Jobs that can take a while: that's the moment to ask for notification permission. */
const isLongJob = (list: Item[]) => list.length >= 5 || list.some((i) => i.kind === 'video' || i.kind === 'audio')

let nextId = 1

/** Button with a label; on narrow screens only the icon, with a tooltip (long press on touch). */
function IconLabelButton({ icon, label, variant = 'outline', ...props }: {
  icon: ReactNode
  label: string
  variant?: 'outline' | 'ghost'
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <TouchTooltip label={label} narrowOnly>
      <Button variant={variant} size="sm" aria-label={label} {...props}>
        {icon}<span className="max-sm:hidden">{label}</span>
      </Button>
    </TouchTooltip>
  )
}

export default function App() {
  const { t, lang } = useI18n()
  const [items, setItems] = useState<Item[]>([])
  const [opts, setOpts] = useState<Options>(loadOptions)
  const [running, setRunning] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [editing, setEditing] = useState<Item | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const cancelRef = useRef(false)

  useEffect(() => { try { localStorage.setItem(OPTS_KEY, JSON.stringify(opts)) } catch { /* ignore */ } }, [opts])

  const patch = useCallback((id: number, p: Partial<Item>) => {
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i)))
  }, [])

  // ---------- Adding / removing ----------
  const addFiles = useCallback((files: File[]) => {
    const added = files.map((file): Item => {
      const ext = extOf(file.name) || (file.type.split('/')[1] || '').replace('jpeg', 'jpg')
      const kind = kindOf(ext) as Kind | null
      const item: Item = {
        id: nextId++, file, ext, kind,
        name: file.name || `${t('pastedName')}.${ext}`,
        target: '', status: kind ? 'ready' : 'unsupported', progress: null,
        preview: kind === 'image' && NATIVE_IMG.includes(ext) ? URL.createObjectURL(file) : undefined,
      }
      item.target = defaultTarget(item)
      return item
    })
    setItems((list) => [...list, ...added])
  }, [t])

  const removeItem = useCallback((id: number) => {
    setItems((list) => {
      const gone = list.find((i) => i.id === id)
      if (gone?.preview) URL.revokeObjectURL(gone.preview)
      return list.filter((i) => i.id !== id)
    })
  }, [])

  const clearAll = () => {
    for (const i of items) if (i.preview) URL.revokeObjectURL(i.preview)
    setItems([])
  }

  const setTarget = (id: number, target: string) => {
    setItems((list) => list.map((i) => (i.id !== id ? i
      : { ...i, target, ...(i.status === 'done' || i.status === 'error' ? { status: 'ready', result: undefined } : {}) })))
  }

  const setTrim = (id: number, trimStart: string, trimEnd: string) => {
    setItems((list) => list.map((i) => (i.id !== id ? i
      : { ...i, trimStart, trimEnd, ...(i.status === 'done' || i.status === 'error' ? { status: 'ready', result: undefined } : {}) })))
  }

  const setPages = (id: number, pages: string) => {
    setItems((list) => list.map((i) => (i.id !== id ? i
      : { ...i, pages, ...(i.status === 'done' || i.status === 'error' ? { status: 'ready', result: undefined } : {}) })))
  }

  const setAllTarget = (target: string) => {
    setItems((list) => list.map((i) => (!isConvertible(i) || i.status === 'busy' || !outputsFor(i).includes(target) ? i
      : { ...i, target, ...(i.status === 'done' || i.status === 'error' ? { status: 'ready', result: undefined } : {}) })))
  }

  // ---------- Installed app: files opened from Finder / Explorer ("Open with → Converter") ----------
  useEffect(() => {
    const lq = (window as unknown as { launchQueue?: { setConsumer: (fn: (p: { files?: { getFile: () => Promise<File> }[] }) => void) => void } }).launchQueue
    lq?.setConsumer(async (params) => {
      if (params.files?.length) addFiles(await Promise.all(params.files.map((h) => h.getFile())))
    })
  }, [addFiles])

  // ---------- "Install app" (Chrome/Edge; Safari uses File → Add to Dock) ----------
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<unknown> } | null>(null)
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallPrompt(e as unknown as { prompt: () => Promise<unknown> }) }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])

  // ---------- Drag & drop and paste anywhere on the page ----------
  useEffect(() => {
    let depth = 0
    // Only drags that carry files count (not, say, reordering pages in the editor).
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (depth++ === 0) setDragging(true) }
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault() }
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (--depth <= 0) { depth = 0; setDragging(false) } }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      if (e.dataTransfer?.files.length) addFiles([...e.dataTransfer.files])
    }
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])]
      if (files.length) addFiles(files)
    }
    document.addEventListener('dragenter', enter)
    document.addEventListener('dragover', over)
    document.addEventListener('dragleave', leave)
    document.addEventListener('drop', drop)
    document.addEventListener('paste', paste)
    return () => {
      document.removeEventListener('dragenter', enter)
      document.removeEventListener('dragover', over)
      document.removeEventListener('dragleave', leave)
      document.removeEventListener('drop', drop)
      document.removeEventListener('paste', paste)
    }
  }, [addFiles])

  // ---------- Converting ----------
  const ctxFor = (id: number) => ({
    t,
    onProgress: (p: number | null) => patch(id, { progress: p }),
    isCancelled: () => cancelRef.current,
    onEngine: (msg: string) => (msg ? toast.loading(msg, { id: 'engine' }) : toast.dismiss('engine')),
  })
  const engineOpts = () => ({ ...opts, imgQ: opts.imgQ / 100, lang })

  const zipAll = async () => {
    const done = itemsRef.current.filter((i) => i.status === 'done' && i.result && !i.result.print).map((i) => i.result!)
    if (done.length) download({ blob: await zipFiles(done), name: `${t('zipName')}.zip` })
  }

  const runQueue = async () => {
    if (running) return
    setRunning(true)
    cancelRef.current = false
    const queue = itemsRef.current.filter(isPending)
    if (opts.notify && isLongJob(queue) && notifyPermission() === 'default') void requestNotifyPermission()
    let ok = 0
    let failed = 0
    let last: Item['result']
    for (const item of queue) {
      if (cancelRef.current) break
      if (!itemsRef.current.some((i) => i.id === item.id)) continue
      patch(item.id, { status: 'busy', progress: null, error: undefined })
      try {
        const result = await convert(item, engineOpts(), ctxFor(item.id))
        patch(item.id, { status: 'done', result, progress: 1 })
        ok++
        if (result.print) await printHtml(result.blob)
        else last = result
      } catch (e) {
        console.error(e)
        const cancelled = cancelRef.current || e instanceof Cancelled
        patch(item.id, { status: cancelled ? 'ready' : 'error', error: (e as Error).message || String(e) })
        if (!cancelled) failed++
      }
    }
    setRunning(false)
    if (ok === 1 && queue.length === 1 && last) {
      download(last)
      toast.success(t('toastDoneOne', { name: last.name }))
      if (opts.notify) notifyIfHidden('Converter', t('toastDoneOne', { name: last.name }))
    } else if (ok > 0) {
      toast.success(t('toastDoneMany', { n: ok }), { action: { label: t('downloadAllShort'), onClick: zipAll } })
      if (opts.notify) notifyIfHidden('Converter', t('toastDoneMany', { n: ok }) + (failed ? ` · ${t('toastFailed', { n: failed })}` : ''))
    }
    if (failed) {
      toast.error(t('toastFailed', { n: failed }))
      if (opts.notify && !ok) notifyIfHidden('Converter', t('toastFailed', { n: failed }), { error: true })
    }
  }

  /** Combines the files in the list into one result: a PDF, a GIF/video slideshow, or a ZIP of the originals. */
  const combine = async (mode: 'pdf' | 'gif' | 'mp4' | 'zip') => {
    if (running) return
    const all = itemsRef.current
    const sources = mode === 'pdf' ? all.filter((i) => i.kind === 'image' || i.kind === 'pdf')
      : mode === 'zip' ? all.filter((i) => i.file)
        : all.filter((i) => i.kind === 'image')
    if (opts.notify && (mode === 'mp4' || isLongJob(sources)) && notifyPermission() === 'default') void requestNotifyPermission()
    setRunning(true)
    cancelRef.current = false
    const name = `${t(mode === 'pdf' ? 'combinedName' : mode === 'zip' ? 'packName' : 'slideshowName')}.${mode}`
    const id = nextId++
    setItems((list) => [...list, { id, name, ext: mode, kind: 'result', target: '', status: 'busy', progress: 0 }])
    try {
      const ctx = ctxFor(id)
      const blob = mode === 'pdf' ? await combineToPdf(sources, engineOpts(), ctx)
        : mode === 'zip' ? await zipFiles(sources.map((i) => ({ name: i.name, blob: i.file! })))
          : await makeSlideshow(sources, mode, engineOpts(), ctx)
      const result = { blob, name }
      patch(id, { status: 'done', result, progress: 1 })
      download(result)
      toast.success(t('toastDoneOne', { name }))
      if (opts.notify) notifyIfHidden('Converter', t('toastDoneOne', { name }))
    } catch (e) {
      console.error(e)
      patch(id, { status: 'error', error: (e as Error).message || String(e) })
      toast.error(t('toastFailed', { n: 1 }))
      if (opts.notify) notifyIfHidden('Converter', t('toastFailed', { n: 1 }), { error: true })
    }
    setRunning(false)
  }

  const saveEdited = (blob: Blob) => {
    if (!editing) return
    const name = `${baseName(editing.name)}-${t('suffixEdited')}.pdf`
    const result = { blob, name }
    setItems((list) => [...list, { id: nextId++, name, ext: 'pdf', kind: 'result', target: '', status: 'done', progress: 1, result }])
    setEditing(null)
    download(result)
    toast.success(t('toastDoneOne', { name }))
  }

  const stop = () => { cancelRef.current = true; killFFmpeg() }

  // Dev-only hook for automated testing (stripped from production builds).
  if (import.meta.env.DEV) {
    Object.assign(window, { __converter: { addFiles, setTarget, setPages, runQueue, items: () => itemsRef.current, ffmpegThreaded, combine, setTrim, edit: (id: number) => setEditing(itemsRef.current.find((i) => i.id === id) ?? null) } })
  }

  // ---------- Derived values ----------
  const convertible = items.filter(isConvertible)
  const todo = convertible.filter(isPending).length
  const done = items.filter((i) => i.status === 'done')
  const zippable = done.filter((i) => !i.result?.print).length
  const allTargets = useMemo(() => [...new Set(convertible.flatMap((i) => outputsFor(i)))], [convertible])
  const pdfable = convertible.filter((i) => i.kind === 'image' || i.kind === 'pdf').length
  const images = convertible.filter((i) => i.kind === 'image').length
  const originals = items.filter((i) => i.file).length
  const total = items.reduce((s, i) => s + (i.file?.size || 0), 0)
  const summary = `${t(items.length === 1 ? 'summaryOne' : 'summaryMany', { n: items.length })} · ${fmtSize(total)}`
    + (done.length ? ` · ${t('doneN', { n: done.length })}` : '')

  return (
    <div className="min-h-svh bg-background">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4">
          <div className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ArrowLeftRightIcon className="size-4" />
          </div>
          <span className="font-semibold tracking-tight max-[400px]:sr-only">Converter</span>
          <div className="ml-auto flex items-center gap-1.5">
            {installPrompt && (
              <TouchTooltip label={t('installApp')}>
                <Button variant="ghost" size="icon" aria-label={t('installApp')}
                  onClick={async () => { await installPrompt.prompt(); setInstallPrompt(null) }}>
                  <MonitorDownIcon />
                </Button>
              </TouchTooltip>
            )}
            <LanguageSelect />
            <ModeToggle />
            <StarButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 pt-10 pb-16">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t('heroTitle')}</h1>
          <p className="max-w-xl text-muted-foreground">{t('subtitle')}</p>
        </div>

        <DropZone dragging={dragging} onFiles={addFiles} />

        {items.length > 0 && (
          <Card className="gap-0 pb-0 animate-in fade-in-0 slide-in-from-bottom-2 duration-300">
            <CardHeader className="border-b pb-4">
              <CardTitle>{t('filesHeader')}</CardTitle>
              <CardDescription className="tabular-nums">{summary}</CardDescription>
              <CardAction>
                <Select value="" onValueChange={setAllTarget} disabled={running || !allTargets.length}>
                  <SelectTrigger size="sm" aria-label={t('convertTo')}>
                    <SelectValue placeholder={t('convertTo')} />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {allTargets.map((f) => <SelectItem key={f} value={f} className={targetClass(f)}>{targetLabel(f, t)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </CardAction>
            </CardHeader>

            <ul className="divide-y">
              {items.map((item) => (
                <FileRow
                  key={item.id}
                  item={item}
                  locked={running}
                  onTarget={(v) => setTarget(item.id, v)}
                  onPages={(v) => setPages(item.id, v)}
                  onTrim={(a, b) => setTrim(item.id, a, b)}
                  onDownload={() => item.result && (item.result.print ? printHtml(item.result.blob) : download(item.result))}
                  onRemove={() => removeItem(item.id)}
                  onEdit={item.kind === 'pdf' && item.file ? () => setEditing(item) : undefined}
                />
              ))}
            </ul>

            <CardFooter className="flex-wrap gap-2 border-t bg-muted/40 py-3">
              <IconLabelButton icon={<Trash2Icon />} label={t('clearList')} variant="ghost" onClick={clearAll} disabled={running} />
              <div className="ml-auto flex items-center gap-2">
                <DropdownMenu>
                  <TouchTooltip label={t('combine')} narrowOnly>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" disabled={running || originals === 0} aria-label={t('combine')}>
                        <LayersIcon /><span className="max-sm:hidden">{t('combine')}</span><ChevronDownIcon className="max-sm:hidden" />
                      </Button>
                    </DropdownMenuTrigger>
                  </TouchTooltip>
                  <DropdownMenuContent align="end" className="min-w-60 [&_[role=menuitem]]:whitespace-nowrap">
                    <DropdownMenuItem disabled={pdfable < 2} onSelect={() => combine('pdf')}><FileStackIcon />{t('combinePdf')}</DropdownMenuItem>
                    <DropdownMenuItem disabled={images < 2} onSelect={() => combine('gif')}><ImagePlayIcon />{t('makeGif')}</DropdownMenuItem>
                    <DropdownMenuItem disabled={images < 2} onSelect={() => combine('mp4')}><FilmIcon />{t('makeVideo')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => combine('zip')}><FileArchiveIcon />{t('packZip')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <IconLabelButton icon={<FolderArchiveIcon />} label={t('downloadZip')} onClick={zipAll} disabled={running || zippable < 2} />
              </div>
              {running
                ? <Button variant="destructive" size="sm" onClick={stop} className="max-sm:w-full"><SquareIcon />{t('stop')}</Button>
                : <Button size="sm" onClick={runQueue} disabled={todo === 0} className="max-sm:w-full">
                    {todo > 1 ? t('convertN', { n: todo }) : t('convert')}
                  </Button>}
            </CardFooter>
          </Card>
        )}

        <SettingsCard opts={opts} onChange={setOpts} />
      </main>

      <PdfEditor file={editing?.file ?? null} name={editing?.name ?? ''} onClose={() => setEditing(null)} onSave={saveEdited} />
    </div>
  )
}
