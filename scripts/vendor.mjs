// Kopieert de browser-builds van de libraries uit node_modules naar public/vendor,
// zodat de converter volledig lokaal en offline werkt (geen CDN nodig).
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => join(root, 'node_modules', p);
const out = join(root, 'public', 'vendor');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const copies = [
  ['@ffmpeg/ffmpeg/dist/esm', 'ffmpeg'],
  ['@ffmpeg/core/dist/esm', 'ffmpeg-core'],
  ['pdf-lib/dist/pdf-lib.esm.min.js', 'pdf-lib.esm.min.js'],
  ['pdfjs-dist/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs'],
  ['heic2any/dist/heic2any.min.js', 'heic2any.min.js'],
  ['jszip/dist/jszip.min.js', 'jszip.min.js'],
  ['mammoth/mammoth.browser.min.js', 'mammoth.browser.min.js'],
];

for (const [from, to] of copies) {
  const dest = join(out, to);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(nm(from), dest, { recursive: true });
}
console.log('vendor klaar →', out);
