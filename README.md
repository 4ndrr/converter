# Converter

An all-in-one file converter that runs entirely in your browser. Nothing is uploaded.
Built with React, Vite, Tailwind CSS and [shadcn/ui](https://ui.shadcn.com).

**Live:** https://4ndrr.github.io/converter/

| Input | Output |
|---|---|
| Image (HEIC, JPG, PNG, WebP, AVIF, GIF, SVG, TIFF, BMP, ICO) | JPG, PNG, WebP, PDF, ICO (favicon, 16–256 px); GIF also → animated WebP, MP4, WebM |
| Video (MP4, MOV, MKV, WebM, AVI, …) | MP4, MOV, WebM, GIF, animated WebP, still frame (JPG/PNG), MP3, WAV, M4A |
| Audio (MP3, WAV, M4A, FLAC, OGG, OPUS, AIFF, …) | MP3, WAV, M4A, OGG, FLAC, OPUS |
| PDF | PNG/JPG per page, TXT; split pages, extract pages (e.g. `1-3, 5`), rotate |
| Word (DOCX) | HTML, TXT, Markdown |
| Spreadsheet (XLSX, XLS, ODS, CSV, TSV, JSON) | XLSX, ODS, CSV (one per sheet), JSON |
| Text (TXT, Markdown) | PDF, HTML; Markdown also → TXT |

Also: merge several images/PDFs into one PDF, download everything as a ZIP,
notifications when conversions finish, light/dark/system theme, and five languages
(English, Dutch, French, German, Spanish).

## Getting started

On macOS, double-click `Converter.command` (it builds the app and opens http://localhost:4390), or:

```bash
npm install     # once; also copies the ffmpeg core to public/vendor
npm run dev     # develop with hot reload at http://localhost:4390
npm run build   # production build in dist/
npm start       # serve dist/ at http://localhost:4390
```

## Deployment

The site is hosted on GitHub Pages from the `gh-pages` branch. To publish the
current code:

```bash
npm run deploy   # builds and pushes dist/ to gh-pages; live in about a minute
```

The build uses relative paths, so the same output works under `/converter/` and at
the root of a custom domain.

**Custom domain:** create a DNS `CNAME` record for your (sub)domain pointing to
`4ndrr.github.io`, put the domain in `public/CNAME`, run `npm run deploy`, and
enable **Enforce HTTPS** under Settings → Pages once the certificate is ready.

## Project structure

- `src/lib/engine.js` — all conversion logic (canvas, ffmpeg.wasm, pdf.js, pdf-lib, heic2any, mammoth, JSZip)
- `src/App.tsx` — queue, converting, merging, drag & drop and paste
- `src/components/` — app components; `ui/` contains the shadcn/ui components
- `src/components/star-button.tsx` — "Star on GitHub" button from [Uiverse](https://uiverse.io/elijahgummer/unlucky-rattlesnake-65) (MIT)
- `src/lib/strings.ts` — translations; to add a language, copy a block and translate it

## Limitations

- Video and audio use ffmpeg.wasm (single-threaded). It works well, but long videos convert more slowly than with native ffmpeg.
- DOCX → PDF is not possible in the browser.
- AVIF output depends on whether your browser can encode AVIF.
- Text → PDF uses the standard PDF fonts, which cover Western European languages; emoji are left out.
