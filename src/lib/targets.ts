import { isAction } from './engine'
import type { TFn } from './i18n'

const TOOL_KEYS: Record<string, string> = {
  'pdf-compress': 'toolCompress',
  'pdf-delete': 'toolDelete',
  'pdf-split': 'toolSplit',
  'pdf-extract': 'toolExtract',
  'pdf-rot-r': 'toolRotR',
  'pdf-rot-l': 'toolRotL',
  'pdf-rot-180': 'toolRot180',
  'pdf-print': 'toolPrintPdf',
  'ocr-txt': 'toolOcr',
}

/** Formats whose plain upper-case extension would be unclear. */
const FORMAT_LABELS: Record<string, string> = { ttf: 'TTF / OTF', tgz: 'TAR.GZ' }

/** Readable label for a target: "JPG" for formats, a translated action for PDF tools. */
export function targetLabel(target: string, t: TFn) {
  return isAction(target) ? t(TOOL_KEYS[target]) : FORMAT_LABELS[target] ?? target.toUpperCase()
}

/** Formats are shown in a monospace badge style; actions as normal text. */
export function targetClass(target: string) {
  return isAction(target) ? 'text-xs' : 'font-mono text-xs uppercase'
}
