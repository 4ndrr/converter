import { CheckIcon, DownloadIcon, FileAudioIcon, FileIcon, FileTextIcon, FileVideoIcon, ImageIcon, Loader2Icon, XIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { fmtSize, outputsFor } from '@/lib/engine'
import { useI18n } from '@/lib/i18n'
import type { Item } from '@/lib/types'

const KIND_ICON = {
  image: ImageIcon,
  video: FileVideoIcon,
  audio: FileAudioIcon,
  pdf: FileTextIcon,
  doc: FileTextIcon,
  result: FileTextIcon,
}

type Props = {
  item: Item
  locked: boolean
  onTarget: (target: string) => void
  onDownload: () => void
  onRemove: () => void
}

export function FileRow({ item, locked, onTarget, onDownload, onRemove }: Props) {
  const { t } = useI18n()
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
              <span className="truncate">{item.result.name} · {fmtSize(item.result.blob.size)}</span>
            </span>
          )}
          {item.status === 'error' && <span className="truncate text-destructive" title={item.error}>{item.error || t('failed')}</span>}
          {item.status === 'unsupported' && <span className="truncate text-destructive">{t('unsupportedFmt', { ext: item.ext || '?' })}</span>}
        </div>
        {item.status === 'busy' && (
          <Progress
            value={item.progress == null ? undefined : Math.max(2, item.progress * 100)}
            className={item.progress == null ? 'mt-2 [&>[data-slot=progress-indicator]]:w-1/3 [&>[data-slot=progress-indicator]]:animate-pulse' : 'mt-2'}
          />
        )}
      </div>

      {outs.length > 0 && (
        <Select value={item.target} onValueChange={onTarget} disabled={locked || item.status === 'busy'}>
          <SelectTrigger size="sm" aria-label={t('targetFormat')} className="w-[5.5rem] font-mono text-xs uppercase">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {outs.map((f) => <SelectItem key={f} value={f} className="font-mono text-xs uppercase">{f}</SelectItem>)}
          </SelectContent>
        </Select>
      )}

      <div className="flex shrink-0 items-center gap-0.5">
        {item.status === 'done' && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={onDownload} aria-label={t('download')}>
                <DownloadIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('download')}</TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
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
          </TooltipTrigger>
          <TooltipContent>{t('remove')}</TooltipContent>
        </Tooltip>
      </div>
    </li>
  )
}
