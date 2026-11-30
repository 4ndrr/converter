import { useRef } from 'react'
import { UploadIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '@/lib/i18n'

const FORMATS = 'HEIC · JPG · PNG · WebP · AVIF · GIF · SVG · TIFF · MP4 · MOV · MKV · WebM · MP3 · WAV · M4A · FLAC · OGG · PDF · DOCX · ODT · RTF · EPUB · XLSX · XLS · ODS · NUMBERS · CSV · JSON · TXT · MD · YAML · XML · SRT · VTT · PSD · RAW (CR2, NEF, ARW, DNG, …) · ZIP · RAR · 7Z · TAR · GZ · TTF · OTF · WOFF · WOFF2'

export function DropZone({ dragging, onFiles }: { dragging: boolean; onFiles: (files: File[]) => void }) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  return (
    <button
      type="button"
      onClick={() => input.current?.click()}
      className={cn(
        'group flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed bg-card px-6 py-10 text-center transition-colors outline-none',
        'hover:border-foreground/25 hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
        dragging && 'border-primary bg-muted/60',
      )}
    >
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles([...e.target.files])
          e.target.value = ''
        }}
      />
      <span
        className={cn(
          'mb-3 flex size-11 items-center justify-center rounded-lg border bg-background shadow-xs transition-transform',
          dragging ? 'scale-110' : 'group-hover:-translate-y-0.5',
        )}
      >
        <UploadIcon className="size-5 text-muted-foreground" />
      </span>
      <span className="text-sm font-medium">{t('dropTitle')}</span>
      <span className="text-sm text-muted-foreground">{t('dropHint')}</span>
      <span className="mt-3 max-w-md text-xs text-muted-foreground/80">{FORMATS}</span>
    </button>
  )
}
