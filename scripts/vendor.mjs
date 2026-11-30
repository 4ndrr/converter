// Copies the ffmpeg.wasm cores (single- and multi-threaded, ~31 MB each) to public/vendor so
// Vite serves them as static files and the converter works fully locally and offline.
// The other libraries (pdf.js, pdf-lib, heic2any, mammoth, jszip) are bundled by Vite.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vendor');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm'), join(out, 'ffmpeg-core'), { recursive: true });
cpSync(join(root, 'node_modules', '@ffmpeg', 'core-mt', 'dist', 'esm'), join(out, 'ffmpeg-core-mt'), { recursive: true });
// Tesseract OCR: worker + the LSTM-only engine builds (the language data comes from jsDelivr on first use).
mkdirSync(join(out, 'tesseract', 'core'), { recursive: true });
cpSync(join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js'), join(out, 'tesseract', 'worker.min.js'));
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  cpSync(join(root, 'node_modules', 'tesseract.js-core', f), join(out, 'tesseract', 'core', f));
}
// libarchive.js (RAR, 7z, TAR, …) runs in its own worker that loads its wasm next to itself.
for (const f of ['worker-bundle.js', 'libarchive.wasm']) {
  mkdirSync(join(out, 'libarchive'), { recursive: true });
  cpSync(join(root, 'node_modules', 'libarchive.js', 'dist', f), join(out, 'libarchive', f));
}
console.log('vendor ready →', out);
