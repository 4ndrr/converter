# Converter

All-in-1 bestandsconverter die volledig in de browser draait (niets wordt geüpload).
Gebouwd met React, Vite, Tailwind CSS en [shadcn/ui](https://ui.shadcn.com).

| Invoer | Uitvoer |
|---|---|
| Afbeelding (HEIC, JPG, PNG, WebP, AVIF, GIF, SVG, TIFF, BMP, ICO) | JPG, PNG, WebP, PDF (GIF ook → MP4/WebM) |
| Video (MP4, MOV, MKV, WebM, AVI, …) | MP4, MOV, WebM, GIF, MP3, WAV, M4A |
| Audio (MP3, WAV, M4A, FLAC, OGG, OPUS, AIFF, …) | MP3, WAV, M4A, OGG, FLAC, OPUS |
| PDF | PNG/JPG per pagina (ZIP bij meerdere), TXT |
| Word (DOCX) | HTML, TXT, Markdown |

Extra: meerdere afbeeldingen/PDF's combineren tot één PDF, alles als ZIP downloaden,
meldingen bij voltooiing, licht/donker/systeem-thema, en vijf talen (EN, NL, FR, DE, ES).

## Starten

Dubbelklik `Converter.command` (bouwt en opent http://localhost:4390), of:

```bash
npm install     # eenmalig; kopieert ook de ffmpeg-core naar public/vendor
npm run dev     # ontwikkelen met hot reload op http://localhost:4390
npm run build   # productieversie in dist/
npm start       # dist/ serveren op http://localhost:4390
```

## Structuur

- `src/lib/engine.js` — alle conversielogica (canvas, ffmpeg.wasm, pdf.js, pdf-lib, heic2any, mammoth, JSZip)
- `src/App.tsx` — wachtrij, converteren, combineren, slepen/plakken
- `src/components/` — eigen componenten; `ui/` bevat de shadcn-componenten
- `src/components/star-button.tsx` — "Star on GitHub"-knop van [Uiverse](https://uiverse.io/elijahgummer/unlucky-rattlesnake-65) (MIT)
- `src/lib/strings.ts` — vertalingen; een taal toevoegen = een blok kopiëren en vertalen

Video/audio gebruikt ffmpeg.wasm (single-thread): werkt prima, maar lange video's zijn trager dan native ffmpeg.
