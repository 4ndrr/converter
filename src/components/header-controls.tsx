import { LanguagesIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { useTheme } from '@/lib/theme'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { LANGS, useI18n } from '@/lib/i18n'

export function LanguageSelect() {
  const { lang, setLang, t } = useI18n()
  return (
    <Select value={lang} onValueChange={setLang}>
      <SelectTrigger size="sm" aria-label={t('language')} className="gap-1.5 max-sm:[&>[data-slot=select-value]]:hidden max-sm:[&>svg:last-child]:hidden">
        <LanguagesIcon className="text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {Object.entries(LANGS).map(([code, name]) => (
          <SelectItem key={code} value={code}>{name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function ModeToggle() {
  const { theme = 'system', setTheme } = useTheme()
  const { t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('theme')}>
          <SunIcon className="scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
          <MoonIcon className="absolute scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light"><SunIcon />{t('themeLight')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><MoonIcon />{t('themeDark')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><MonitorIcon />{t('themeSystem')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
