// Kopieert de ffmpeg.wasm-core (± 31 MB) naar public/vendor, zodat Vite hem als
// statisch bestand serveert en de converter volledig lokaal en offline werkt.
// De andere libraries (pdf.js, pdf-lib, heic2any, mammoth, jszip) bundelt Vite zelf.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'vendor');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm'), join(out, 'ffmpeg-core'), { recursive: true });
console.log('vendor klaar →', out);
