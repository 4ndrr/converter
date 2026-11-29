# Converter

All-in-1 bestandsconverter die volledig in de browser draait (niets wordt geüpload).

| Invoer | Uitvoer |
|---|---|
| Afbeelding (HEIC, JPG, PNG, WebP, AVIF, GIF, SVG, TIFF, BMP, ICO) | JPG, PNG, WebP, PDF (GIF ook → MP4/WebM) |
| Video (MP4, MOV, MKV, WebM, AVI, …) | MP4, MOV, WebM, GIF, MP3, WAV, M4A |
| Audio (MP3, WAV, M4A, FLAC, OGG, OPUS, AIFF, …) | MP3, WAV, M4A, OGG, FLAC, OPUS |
| PDF | PNG/JPG per pagina (ZIP bij meerdere), TXT |
| Word (DOCX) | HTML, TXT, Markdown |

Extra: meerdere afbeeldingen/PDF's combineren tot één PDF, alles als ZIP downloaden.

## Starten

Dubbelklik `Converter.command`, of:

```bash
npm install   # eenmalig; kopieert libraries naar public/vendor
npm start     # http://localhost:4390
```

Video/audio gebruikt ffmpeg.wasm (single-thread): werkt prima, maar lange video's zijn trager dan native ffmpeg.
