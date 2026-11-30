import { useState, type ReactNode } from 'react'
import { BellIcon, ChevronDownIcon, SlidersHorizontalIcon } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { notifyPermission, requestNotifyPermission, type Permission } from '@/lib/notify'
import { useI18n } from '@/lib/i18n'
import type { Options } from '@/lib/types'

const OPEN_KEY = 'converter-settings-open'

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={id} className="font-normal">{label}</Label>
      {children}
    </div>
  )
}

function Choice({ id, value, onChange, options }: {
  id: string
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} size="sm" className="w-36"><SelectValue /></SelectTrigger>
      <SelectContent align="end">
        {options.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

export function SettingsCard({ opts, onChange }: { opts: Options; onChange: (o: Options) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(OPEN_KEY) === '1' } catch { return false }
  })
  const toggle = (v: boolean) => {
    setOpen(v)
    try { localStorage.setItem(OPEN_KEY, v ? '1' : '') } catch { /* ignore */ }
  }
  const set = <K extends keyof Options>(k: K, v: Options[K]) => onChange({ ...opts, [k]: v })
  const [permission, setPermission] = useState<Permission>(notifyPermission)
  const toggleNotify = (on: boolean) => {
    set('notify', on)
    // Turning it on is a clear moment to ask (this runs inside the click).
    if (on && permission === 'default') requestNotifyPermission().then(setPermission)
  }

  return (
    <Collapsible open={open} onOpenChange={toggle} asChild>
      <Card className="gap-0 py-0">
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-4 py-4 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <SlidersHorizontalIcon className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">{t('settings')}</span>
          <ChevronDownIcon className={`ml-auto size-4 text-muted-foreground transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </CollapsibleTrigger>
        <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
          <Separator />
          <div className="grid gap-x-8 gap-y-6 p-4 sm:grid-cols-2">
            <section className="space-y-3">
              <CardHeader className="px-0"><CardTitle className="text-sm">{t('legendImage')}</CardTitle></CardHeader>
              <CardContent className="space-y-4 px-0">
                <Field label={t('quality')} id="imgQ">
                  <div className="flex w-36 items-center gap-3">
                    <Slider id="imgQ" min={40} max={100} step={1} value={[opts.imgQ]} onValueChange={([v]) => set('imgQ', v)} />
                    <span className="w-7 text-right text-xs text-muted-foreground tabular-nums">{opts.imgQ}</span>
                  </div>
                </Field>
                <Field label={t('slideSec')} id="slideSec">
                  <Choice id="slideSec" value={String(opts.slideSec)} onChange={(v) => set('slideSec', Number(v))}
                    options={['0.5', '1', '2', '3', '5'].map((s) => [s, `${s.replace('.', ',')} s`])} />
                </Field>
                <Field label={t('maxSize')} id="imgMax">
                  <Choice id="imgMax" value={String(opts.imgMax)} onChange={(v) => set('imgMax', Number(v))}
                    options={[['0', t('original')], ['3840', '3840 px (4K)'], ['2048', '2048 px'], ['1600', '1600 px'], ['1080', '1080 px'], ['512', '512 px'], ['-1', t('exactSize')]]} />
                </Field>
                {opts.imgMax === -1 && (
                  <>
                    <Field label={t('widthHeight')} id="imgW">
                      <div className="flex w-36 items-center gap-1 text-xs text-muted-foreground">
                        <Input id="imgW" inputMode="numeric" className="h-7 text-xs tabular-nums" value={opts.imgW || ''} placeholder="auto"
                          onChange={(e) => set('imgW', Math.min(10000, Math.max(0, parseInt(e.target.value, 10) || 0)))} aria-label={t('width')} />
                        ×
                        <Input id="imgH" inputMode="numeric" className="h-7 text-xs tabular-nums" value={opts.imgH || ''} placeholder="auto"
                          onChange={(e) => set('imgH', Math.min(10000, Math.max(0, parseInt(e.target.value, 10) || 0)))} aria-label={t('height')} />
                      </div>
                    </Field>
                    {opts.imgW > 0 && opts.imgH > 0 && (
                      <Field label={t('fit')} id="imgFit">
                        <Choice id="imgFit" value={opts.imgFit} onChange={(v) => set('imgFit', v as Options['imgFit'])}
                          options={[['cover', t('fitCover')], ['contain', t('fitContain')]]} />
                      </Field>
                    )}
                  </>
                )}
                <Field label={t('maxFileSize')} id="maxKB">
                  <Choice id="maxKB" value={String(opts.maxKB)} onChange={(v) => set('maxKB', Number(v))}
                    options={[['0', t('noLimit')], ['100', '100 KB'], ['250', '250 KB'], ['500', '500 KB'], ['1000', '1 MB'], ['2000', '2 MB'], ['5000', '5 MB']]} />
                </Field>
                <p className="text-xs text-muted-foreground">{t('metadataNote')}</p>
              </CardContent>
            </section>
            <section className="space-y-3">
              <CardHeader className="px-0"><CardTitle className="text-sm">{t('legendVideo')}</CardTitle></CardHeader>
              <CardContent className="space-y-4 px-0">
                <Field label={t('resolution')} id="vidRes">
                  <Choice id="vidRes" value={String(opts.vidRes)} onChange={(v) => set('vidRes', Number(v))}
                    options={[['0', t('original')], ['1080', '1080p'], ['720', '720p'], ['480', '480p']]} />
                </Field>
                <Field label={t('frameAt')} id="frameAt">
                  <Choice id="frameAt" value={String(opts.frameAt)} onChange={(v) => set('frameAt', Number(v))}
                    options={['0', '1', '3', '5', '10'].map((s) => [s, `${s} s`])} />
                </Field>
                <Field label={t('quality')} id="vidQ">
                  <Choice id="vidQ" value={opts.vidQ} onChange={(v) => set('vidQ', v as Options['vidQ'])}
                    options={[['high', t('high')], ['normal', t('normal')], ['small', t('small')]]} />
                </Field>
              </CardContent>
            </section>
            <section className="space-y-3">
              <CardHeader className="px-0"><CardTitle className="text-sm">{t('legendAudio')}</CardTitle></CardHeader>
              <CardContent className="px-0">
                <Field label={t('bitrate')} id="audBr">
                  <Choice id="audBr" value={String(opts.audBr)} onChange={(v) => set('audBr', Number(v))}
                    options={['128', '192', '256', '320'].map((b) => [b, `${b} kbps`])} />
                </Field>
              </CardContent>
            </section>
            <section className="space-y-3">
              <CardHeader className="px-0"><CardTitle className="text-sm">{t('legendPdf')}</CardTitle></CardHeader>
              <CardContent className="px-0">
                <Field label={t('resolution')} id="pdfDpi">
                  <Choice id="pdfDpi" value={String(opts.pdfDpi)} onChange={(v) => set('pdfDpi', Number(v))}
                    options={['72', '150', '300'].map((d) => [d, `${d} dpi`])} />
                </Field>
              </CardContent>
            </section>
            {permission !== 'unsupported' && (
              <section className="space-y-3 sm:col-span-2">
                <Separator />
                <div className="flex items-start justify-between gap-4 pt-3">
                  <div className="flex gap-3">
                    <BellIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div className="space-y-1">
                      <Label htmlFor="notify">{t('notifyLabel')}</Label>
                      <p className="text-xs text-muted-foreground">
                        {opts.notify && permission === 'denied' ? t('notifyBlocked') : t('notifyHint')}
                      </p>
                    </div>
                  </div>
                  <Switch id="notify" checked={opts.notify} onCheckedChange={toggleNotify} />
                </div>
              </section>
            )}
          </div>
          <CardDescription className="sr-only">{t('settings')}</CardDescription>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}
