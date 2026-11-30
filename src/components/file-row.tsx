import { ScissorsIcon, BracesIcon, CaptionsIcon, FileArchiveIcon, TypeIcon, CheckIcon, DownloadIcon, FilePenLineIcon, PrinterIcon, FileAudioIcon, FileCodeIcon, FileIcon, FileSpreadsheetIcon, FileTextIcon, FileVideoIcon, ImageIcon, Loader2Icon, XIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TouchTooltip } from '@/components/touch-tooltip'
import { fmtSize, needsPages, outputsFor } from '@/lib/engine'
import { useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { targetClass, targetLabel } from '@/lib/targets'
import type { Item } from '@/lib/types'

const KIND_ICON = {
  image: ImageIcon,
  video: FileVideoIcon,
  audio: FileAudioIcon,
  pdf: FileTextIcon,
  doc: FileTextIcon,
  sheet: FileSpreadsheetIcon,
  text: FileCodeIcon,
  subtitle: CaptionsIcon,
  data: BracesIcon,
  archive: FileArchiveIcon,
  font: TypeIcon,
  result: FileTextIcon,
}

type Props = {
  item: Item
  locked: boolean
  onTarget: (target: string) => void
  onPages: (pages: string) => void
  onTrim: (start: string, end: string) => void
  onDownload: () => void
  onRemove: () => void
  /** opens the page editor (PDFs only) */
  onEdit?: () => void
}

export function FileRow({ item, locked, onTarget, onPages, onTrim, onDownload, onRemove, onEdit }: Props) {
  const { t } = useI18n()
  const canTrim = (item.kind === 'video' || item.kind === 'audio') && !['jpg', 'png'].includes(item.target)
  const [trimOpen, setTrimOpen] = useState(!!(item.trimStart || item.trimEnd))
  const outs = outputsFor(item)
  const Icon = item.kind ? KIND_ICON[item.kind] : FileIcon
  const size = fmtSize(item.file?.size ?? item.result?.blob.size ?? 0)

  return (
    <li className="flex items-center gap-3 px-4 py-3 animate-in fade-in-0 slide-in-from-top-1 duration-200">
      <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
        {item.preview
          ? <img src={item.preview} alt="" className="size-full object-cover" />
          : <Icon className="size-4 text-muted-foreground" />}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-medium" title={item.name}>{item.name}</p>
          <Badge variant="outline" className="hidden font-mono uppercase sm:inline-flex">{item.ext || '?'}</Badge>
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          <span className="shrink-0">{size}</span>
          {item.status === 'busy' && (
            <span className="flex items-center gap-1"><Loader2Icon className="size-3 animate-spin" />{t('busy')}</span>
          )}
          {item.status === 'done' && item.result && (
            <span className="flex min-w-0 items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <CheckIcon className="size-3 shrink-0" />
              <span className="truncate">{item.result.print ? t('printOpened') : `${item.result.name} · ${fmtSize(item.result.blob.size)}`}</span>
            </span>
          )}
          {item.status === 'error' && <span className="truncate text-destructive" title={item.error}>{item.error || t('failed')}</span>}
          {item.status === 'unsupported' && <span className="truncate text-destructive">{t('unsupportedFmt', { ext: item.ext || '?' })}</span>}
        </div>
        {item.target === 'pdf-compress' && item.status === 'ready' && (
          <p className="mt-1 text-xs text-muted-foreground">{t('compressHint')}</p>
        )}
        {canTrim && trimOpen && item.status !== 'busy' && (
          <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Input value={item.trimStart ?? ''} onChange={(e) => onTrim(e.target.value, item.trimEnd ?? '')}
              placeholder="0:00" aria-label={t('trimStart')} disabled={locked} className="h-7 w-20 text-xs tabular-nums" />
            <span>→</span>
            <Input value={item.trimEnd ?? ''} onChange={(e) => onTrim(item.trimStart ?? '', e.target.value)}
              placeholder={t('trimEndPlaceholder')} aria-label={t('trimEnd')} disabled={locked} className="h-7 w-20 text-xs tabular-nums" />
            <span className="max-sm:hidden">{t('trimHint')}</span>
          </div>
        )}
        {needsPages(item.target) && item.status !== 'busy' && (
          <Input
            value={item.pages ?? ''}
            onChange={(e) => onPages(e.target.value)}
            placeholder={t('pagesPlaceholder')}
            aria-label={t('pagesPlaceholder')}
            inputMode="numeric"
            disabled={locked}
            className="mt-2 h-7 max-w-52 text-xs"
          />
        )}
        {item.status === 'busy' && (
          <Progress
            value={item.progress == null ? undefined : Math.max(2, item.progress * 100)}
            className={item.progress == null ? 'mt-2 [&>[data-slot=progress-indicator]]:w-1/3 [&>[data-slot=progress-indicator]]:animate-pulse' : 'mt-2'}
          />
        )}
      </div>

      {outs.length > 0 && (
        <Select value={item.target} onValueChange={onTarget} disabled={locked || item.status === 'busy'}>
          <SelectTrigger size="sm" aria-label={t('targetFormat')} className={`min-w-[5.5rem] max-w-40 ${targetClass(item.target)}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {outs.map((f) => <SelectItem key={f} value={f} className={targetClass(f)}>{targetLabel(f, t)}</SelectItem>)}
          </SelectContent>
        </Select>
      )}

      <div className="flex shrink-0 items-center gap-0.5">
        {canTrim && (
          <TouchTooltip label={t('trim')}>
            <Button variant={trimOpen ? 'secondary' : 'ghost'} size="icon-sm" aria-label={t('trim')} aria-pressed={trimOpen}
              disabled={locked || item.status === 'busy'}
              onClick={() => { if (trimOpen) onTrim('', ''); setTrimOpen(!trimOpen) }}>
              <ScissorsIcon />
            </Button>
          </TouchTooltip>
        )}
        {onEdit && (
          <TouchTooltip label={t('editPages')}>
            <Button variant="ghost" size="icon-sm" onClick={onEdit} disabled={locked || item.status === 'busy'} aria-label={t('editPages')}>
              <FilePenLineIcon />
            </Button>
          </TouchTooltip>
        )}
        {item.status === 'done' && (
          <TouchTooltip label={item.result?.print ? t('printAgain') : t('download')}>
            <Button variant="ghost" size="icon-sm" onClick={onDownload} aria-label={item.result?.print ? t('printAgain') : t('download')}>
              {item.result?.print ? <PrinterIcon /> : <DownloadIcon />}
            </Button>
          </TouchTooltip>
        )}
        <TouchTooltip label={t('remove')}>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onRemove}
            disabled={item.status === 'busy'}
            aria-label={t('remove')}
            className="text-muted-foreground"
          >
            <XIcon />
          </Button>
        </TouchTooltip>
      </div>
    </li>
  )
}
