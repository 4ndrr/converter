// Copies the ffmpeg.wasm core (~31 MB) to public/vendor so Vite serves it as a
// static file and the converter works fully locally and offline.
// The other libraries (pdf.js, pdf-lib, heic2any, mammoth, jszip) are bundled by Vite.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vendor');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm'), join(out, 'ffmpeg-core'), { recursive: true });
console.log('vendor ready →', out);
