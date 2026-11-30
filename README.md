# Converter

An all-in-one file converter that runs entirely in your browser. Nothing is uploaded.
Built with React, Vite, Tailwind CSS and [shadcn/ui](https://ui.shadcn.com).

**Live:** https://4ndrr.github.io/converter/

| Input | Output |
|---|---|
| Image (HEIC, JPG, PNG, WebP, AVIF, GIF, SVG, TIFF, BMP, ICO) | JPG, PNG, WebP, AVIF, PDF, ICO (favicon, 16–256 px); GIF also → animated WebP, MP4, WebM |
| Photoshop (PSD, PSB) | JPG, PNG, WebP, AVIF, PDF, ICO (the merged image) |
| Camera RAW (CR2, CR3, NEF, ARW, DNG, ORF, RW2, RAF, PEF, …) | JPG, PNG, WebP, AVIF, PDF (from the camera's embedded preview, correctly rotated) |
| Video (MP4, MOV, MKV, WebM, AVI, …) | MP4, MOV, MKV, AVI, WebM, GIF, animated WebP, still frame (JPG/PNG), MP3, WAV, M4A |
| Audio (MP3, WAV, M4A, FLAC, OGG, OPUS, AIFF, …) | MP3, WAV, M4A, OGG, FLAC, OPUS, AIFF, M4R (iPhone ringtone, max. 40 s) |
| PDF | PNG/JPG per page, TXT; split pages, extract pages (e.g. `1-3, 5`), rotate |
| Documents (DOCX, ODT, RTF, EPUB) | PDF (via print dialog), HTML, TXT; DOCX also → Markdown |
| Spreadsheet (XLSX, XLS, ODS, Numbers, CSV, TSV) | XLSX, ODS, CSV (one per sheet), JSON, YAML, XML, HTML table, PDF (via print dialog) |
| Data (JSON, YAML, XML) | JSON, YAML, XML, CSV, XLSX |
| Archives (ZIP, RAR, 7z, TAR, GZ, BZ2, XZ, CAB, ISO, …) | ZIP, TAR.GZ (a single .gz file is simply decompressed) |
| Fonts (TTF, OTF, WOFF, WOFF2) | WOFF2, WOFF, TTF/OTF |
| Text (TXT, Markdown) | PDF, HTML; Markdown also → TXT |
| Subtitles (SRT, VTT) | VTT, SRT, TXT |

**Editing while converting:** trim video and audio (start/end time), resize images to an exact size (crop to
fill or fit inside), keep images under a maximum file size, and read text from photos and scanned PDFs (OCR).
Converting images also removes metadata such as GPS location.

**Works as an app:** install it (Chrome/Edge: install button; Safari: File → Add to Dock), open files with
*Open with → Converter*, and use it offline — every engine you've used once is kept by the service worker.

Also: **Combine** several files into one PDF, a GIF or MP4 slideshow, or a ZIP of the originals; download all results as a ZIP,
notifications when conversions finish, light/dark/system theme, and five languages
(English, Dutch, French, German, Spanish).

## Getting started

On macOS, double-click `Converter.command` (it builds the app and opens http://localhost:4390), or:

```bash
npm install     # once; also copies the ffmpeg core to public/vendor
npm run dev     # develop with hot reload at http://localhost:4390
npm test        # unit tests for the conversion logic (Vitest)
npm run build   # production build in dist/
npm start       # serve dist/ at http://localhost:4390
```

## Deployment

The site is hosted on GitHub Pages from the `gh-pages` branch. To publish the
current code:

```bash
npm run deploy   # runs the tests, builds and pushes dist/ to gh-pages; live in about a minute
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

- **Video speed:** ffmpeg runs as WebAssembly. With cross-origin isolation (added by
  `coi-serviceworker` on hosts like GitHub Pages) it uses up to 4 threads — about 2.4× faster than
  single-threaded. More than 4 threads makes ffmpeg.wasm crash, so it's capped; after a crash the
  app retries with the single-threaded core. Native ffmpeg is still faster for long videos.
- **Word → PDF:** browsers can't lay out Word documents page by page, so "PDF (print dialog)" opens the
  document in the print dialog, where you choose *Save as PDF*. Simple documents look right; complex
  layouts won't match Word exactly.
- **Camera RAW:** uses the JPEG preview the camera stores in the file (usually full size), not the
  sensor data, so it looks like the camera's own JPEG; no RAW editing (white balance, exposure).
- **Photoshop:** uses the merged image stored in the file; PSDs saved without *Maximize compatibility*
  don't have one.
- **OCR:** text recognition (Tesseract) downloads the language data from jsDelivr the first time; after that
  it works offline. Results are good for printed text, weaker for handwriting.
- **AVIF:** created by the browser where possible (Safari), otherwise with a WebAssembly encoder
  ([jSquash](https://github.com/jamsinclair/jSquash)), loaded only when you pick AVIF.
- **Text → PDF:** Western European text uses the standard PDF fonts (tiny files). Other Latin scripts,
  Greek and Cyrillic embed [Noto Sans](https://fonts.google.com/noto/specimen/Noto+Sans) (OFL), which
  adds ~300–850 KB. Chinese/Japanese/Korean and emoji aren't supported (emoji are left out).
