// Unit tests for the conversion logic that doesn't need a real browser (canvas, ffmpeg, workers).
// Run with `npm test`; `npm run deploy` runs them before publishing.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { defaultTarget, kindOf, outputsFor, parsePageRanges, parseTime } from './engine.js'
import {
  convertFont, convertSubtitles, extractRawPreview, htmlToText, makeTarGz, parseData, rtfToHtml, serializeData,
} from './extra-formats.js'

const t = (k: string) => k
const item = (name: string) => {
  const ext = name.split('.').pop()!.toLowerCase()
  return { name, ext, kind: kindOf(ext) }
}

describe('formats', () => {
  it('recognises file kinds', () => {
    expect(kindOf('heic')).toBe('image')
    expect(kindOf('nef')).toBe('image')
    expect(kindOf('mkv')).toBe('video')
    expect(kindOf('flac')).toBe('audio')
    expect(kindOf('epub')).toBe('doc')
    expect(kindOf('numbers')).toBe('sheet')
    expect(kindOf('yaml')).toBe('data')
    expect(kindOf('7z')).toBe('archive')
    expect(kindOf('woff2')).toBe('font')
    expect(kindOf('srt')).toBe('subtitle')
    expect(kindOf('exe')).toBeNull()
  })

  it('offers sensible outputs and defaults', () => {
    expect(defaultTarget(item('foto.heic'))).toBe('jpg')
    expect(defaultTarget(item('clip.mov'))).toBe('mp4')
    expect(defaultTarget(item('data.json'))).toBe('xlsx')
    expect(defaultTarget(item('pakket.rar'))).toBe('zip')
    expect(defaultTarget(item('font.ttf'))).toBe('woff2')
    expect(outputsFor(item('ondertitel.srt'))).not.toContain('srt')
    expect(outputsFor(item('config.yml'))).not.toContain('yaml')
    expect(outputsFor(item('brief.odt'))).not.toContain('md')
    expect(outputsFor(item('scan.pdf'))).toContain('ocr-txt')
    expect(outputsFor(item('anim.gif'))).toEqual(expect.arrayContaining(['mp4', 'webm']))
  })
})

describe('parsing helpers', () => {
  it('parses trim times', () => {
    expect(parseTime('')).toBeNull()
    expect(parseTime('15')).toBe(15)
    expect(parseTime('1:02.5')).toBe(62.5)
    expect(parseTime('1:02,5')).toBe(62.5)
    expect(parseTime('01:02:03')).toBe(3723)
    expect(parseTime('abc')).toBeNaN()
  })

  it('parses page ranges in the given order', () => {
    expect(parsePageRanges('3, 1-2', 5)).toEqual([2, 0, 1])
    expect(parsePageRanges('4-', 5)).toEqual([3, 4])
    expect(parsePageRanges('-2', 5)).toEqual([0, 1])
    expect(parsePageRanges('9', 5)).toEqual([])
    expect(parsePageRanges('x', 5)).toEqual([])
  })
})

describe('subtitles', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,500\nHallo <b>wereld</b>\n\n2\n00:00:04,000 --> 00:00:06,000\nTweede\nregel\n'
  it('converts SRT to VTT', () => {
    const vtt = convertSubtitles(srt, 'srt', 'vtt')
    expect(vtt.startsWith('WEBVTT\n')).toBe(true)
    expect(vtt).toContain('00:00:01.000 --> 00:00:03.500')
  })
  it('converts VTT to SRT, dropping VTT-only parts', () => {
    const vtt = 'WEBVTT\n\nNOTE x\n\n00:01.000 --> 00:02.000 align:start\n<v Jan>Hoi <b>daar</b></v>\n'
    expect(convertSubtitles(vtt, 'vtt', 'srt')).toBe('1\n00:00:01,000 --> 00:00:02,000\nHoi <b>daar</b>\n')
  })
  it('extracts plain text', () => {
    expect(convertSubtitles(srt, 'srt', 'txt')).toBe('Hallo wereld\n\nTweede\nregel\n')
  })
})

describe('documents', () => {
  it('reads RTF with formatting, escapes and unicode', () => {
    // '~' stands for a backslash, so no escape sequence can be interpreted before the parser sees it.
    const html = rtfToHtml('{~rtf1~ansi~ansicpg1252{~fonttbl{~f0 Arial;}}~f0 Hallo ~b vet~b0  caf~\'e9 ~u8364?~par Twee~par}'.replace(/~/g, String.fromCharCode(92)))
    expect(html).toBe('<p>Hallo <b>vet</b> café €</p>\n<p>Twee</p>')
  })
  it('turns HTML into readable text', () => {
    expect(htmlToText('<h1>Titel</h1>\n<p>Een <b>alinea</b>.</p><ul><li>a</li><li>b</li></ul>'))
      .toBe('Titel\n\nEen alinea.\n\n• a\n\n• b\n')
  })
})

describe('data formats', () => {
  it('round-trips JSON → YAML → JSON', async () => {
    const value = [{ naam: 'café', aantal: 3, tags: ['a', 'b'] }]
    const yaml = await serializeData(value, 'yaml')
    expect(await parseData(yaml, 'yaml', t)).toEqual(value)
  })
  it('keeps XML attributes and repeated elements', async () => {
    const xml = '<orders><order id="1"><klant>Jan</klant></order><order id="2"><klant>Eva</klant></order></orders>'
    const value = await parseData(xml, 'xml', t)
    expect(value).toEqual({ orders: { order: [{ klant: 'Jan', '@_id': '1' }, { klant: 'Eva', '@_id': '2' }] } })
    expect(await serializeData(value, 'xml')).toContain('<order id="1">')
  })
  it('makes XML element names valid', async () => {
    expect(await serializeData({ 'Blad 1': [{ '1e kolom': 'x' }] }, 'xml')).toContain('<Blad_1>')
  })
  it('reports invalid input clearly', async () => {
    await expect(parseData('{ nope', 'json', t)).rejects.toThrow('errData')
  })
})

describe('archives', () => {
  it('writes a valid tar.gz', async () => {
    const tgz = await makeTarGz([
      { name: 'a.txt', blob: new Blob(['hallo']) },
      { name: 'map/b.txt', blob: new Blob(['café']) },
    ])
    const tar = gunzipSync(new Uint8Array(await tgz.arrayBuffer()))
    const name = (off: number) => new TextDecoder().decode(tar.subarray(off, off + 100)).replace(/\0.*$/s, '')
    expect(name(0)).toBe('a.txt')
    expect(new TextDecoder().decode(tar.subarray(257, 262))).toBe('ustar')
    expect(name(1024)).toBe('map/b.txt') // header (512) + data padded to 512
    expect(new TextDecoder().decode(tar.subarray(1536, 1536 + 5))).toBe('café')
  })
})

describe('fonts', () => {
  const ttf = readFileSync('node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf')
  it('converts TTF → WOFF → TTF without losing tables', async () => {
    const woff = await convertFont(new File([ttf], 'noto.ttf'), 'woff', t)
    expect(woff.ext).toBe('woff')
    expect(String.fromCharCode(...woff.data.slice(0, 4))).toBe('wOFF')
    expect(woff.data.length).toBeLessThan(ttf.length)
    const back = await convertFont(new File([woff.data as BlobPart], 'noto.woff'), 'ttf', t)
    expect(back.ext).toBe('ttf')
    expect(new DataView(back.data.buffer).getUint16(4)).toBe(new DataView(ttf.buffer, ttf.byteOffset).getUint16(4)) // table count
  })
  it('rejects non-fonts', async () => {
    await expect(convertFont(new File(['hallo'], 'x.ttf'), 'woff', t)).rejects.toThrow('errFont')
  })
})

describe('RAW previews', () => {
  /** A minimal baseline JPEG structure with `size` bytes of scan data. */
  const jpeg = (size: number) => new Uint8Array([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, // SOF0
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, // SOS
    ...new Array(size).fill(0x11),
    0xff, 0xd9,
  ])
  it('picks the largest embedded JPEG and the RAW orientation', async () => {
    const header = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0])
    const small = jpeg(3000)
    const big = jpeg(9000)
    const raw = new File([header, new Uint8Array(64), small, new Uint8Array(100), big], 'foto.nef')
    const res = await extractRawPreview(raw)
    expect(res?.orientation).toBe(6)
    expect(res?.jpeg.size).toBe(big.length)
  })
  it('finds a preview at the very end of the file', async () => {
    const big = jpeg(9000)
    expect((await extractRawPreview(new File([new Uint8Array(30), big], 'x.arw')))?.jpeg.size).toBe(big.length)
  })
  it('returns null when there is no usable preview', async () => {
    expect(await extractRawPreview(new File([new Uint8Array(5000)], 'x.cr2'))).toBeNull()
  })
})
