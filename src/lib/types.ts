export type Status = 'ready' | 'busy' | 'done' | 'error' | 'unsupported'
export type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'doc' | 'result'

export type Result = { blob: Blob; name: string }

export type Item = {
  id: number
  file?: File
  name: string
  ext: string
  kind: Kind | null
  target: string
  status: Status
  /** 0..1, of null voor "bezig maar onbekend hoe ver" */
  progress: number | null
  result?: Result
  error?: string
  /** object-URL voor een miniatuur (alleen afbeeldingen die de browser zelf kan tonen) */
  preview?: string
}

export type Options = {
  imgQ: number // 40..100
  imgMax: number
  vidRes: number
  vidQ: 'high' | 'normal' | 'small'
  audBr: number
  pdfDpi: number
}

export const DEFAULT_OPTIONS: Options = { imgQ: 85, imgMax: 0, vidRes: 0, vidQ: 'normal', audBr: 192, pdfDpi: 150 }
