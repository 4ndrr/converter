export type Status = 'ready' | 'busy' | 'done' | 'error' | 'unsupported'
export type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'doc' | 'sheet' | 'data' | 'text' | 'subtitle' | 'archive' | 'font' | 'result'

export type Result = { blob: Blob; name: string; /** HTML meant for the print dialog ("Save as PDF") */ print?: boolean }

export type Item = {
  id: number
  file?: File
  name: string
  ext: string
  kind: Kind | null
  target: string
  status: Status
  /** 0..1, or null for "working, progress unknown" */
  progress: number | null
  result?: Result
  error?: string
  /** page ranges for the "extract pages" PDF action, e.g. "1-3, 5" */
  pages?: string
  /** trim range for video/audio, e.g. "0:15" and "1:30" (empty = from start / to end) */
  trimStart?: string
  trimEnd?: string
  /** object URL for a thumbnail (only images the browser can display natively) */
  preview?: string
}

export type Options = {
  imgQ: number // 40..100
  /** 0 = original, > 0 = longest side in px, -1 = exact size (imgW × imgH) */
  imgMax: number
  imgW: number
  imgH: number
  /** exact size: "cover" crops to fill, "contain" fits inside with padding */
  imgFit: 'cover' | 'contain'
  /** maximum output size in KB for images (0 = no limit) */
  maxKB: number
  vidRes: number
  vidQ: 'high' | 'normal' | 'small'
  audBr: number
  pdfDpi: number
  /** seconds into the video for a still frame (JPG/PNG) */
  frameAt: number
  /** seconds each image is shown in a GIF/video slideshow */
  slideSec: number
  /** system notification when a conversion finishes in the background */
  notify: boolean
}

export const DEFAULT_OPTIONS: Options = { imgQ: 85, imgMax: 0, imgW: 1080, imgH: 1080, imgFit: 'cover', maxKB: 0, vidRes: 0, vidQ: 'normal', audBr: 192, pdfDpi: 150, frameAt: 1, slideSec: 2, notify: true }
