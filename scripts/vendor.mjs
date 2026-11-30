// Copies the ffmpeg.wasm cores (single- and multi-threaded, ~31 MB each) to public/vendor so
// Vite serves them as static files and the converter works fully locally and offline.
// Also copies coi-serviceworker, which adds the cross-origin isolation headers that
// multi-threading needs on hosts where we can't set headers (GitHub Pages).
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
cpSync(join(root, 'node_modules', 'coi-serviceworker', 'coi-serviceworker.min.js'), join(root, 'public', 'coi-serviceworker.js'));
// libarchive.js (RAR, 7z, TAR, …) runs in its own worker that loads its wasm next to itself.
for (const f of ['worker-bundle.js', 'libarchive.wasm']) {
  mkdirSync(join(out, 'libarchive'), { recursive: true });
  cpSync(join(root, 'node_modules', 'libarchive.js', 'dist', f), join(out, 'libarchive', f));
}
console.log('vendor ready →', out);
