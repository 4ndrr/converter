// Conversie-engine: alles draait in de browser.
//   afbeeldingen → canvas (+ heic2any voor HEIC), video/audio → ffmpeg.wasm,
//   PDF → pdf.js / pdf-lib, DOCX → mammoth, ZIP → JSZip.
// De UI geeft een ctx mee: { t, onProgress(p | null), isCancelled(), onEngine(msg) }.
import { FFmpeg } from '@ffmpeg/ffmpeg';

// ---------- Formaten ----------
export const KINDS = {
  image: {
    in: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'heic', 'heif', 'tif', 'tiff', 'ico'],
    out: ['jpg', 'png', 'webp', 'avif', 'pdf'],
  },
  video: {
    in: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'wmv', 'flv', '3gp', 'mpg', 'mpeg', 'ts', 'mts'],
    out: ['mp4', 'mov', 'webm', 'gif', 'mp3', 'wav', 'm4a'],
  },
  audio: {
    in: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus', 'wma', 'aiff', 'aif', 'amr', 'caf'],
    out: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'opus'],
  },
  pdf: { in: ['pdf'], out: ['png', 'jpg', 'txt'] },
  doc: { in: ['docx'], out: ['html', 'txt', 'md'] },
};
export const MIME = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif',
  pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac',
  opus: 'audio/ogg', txt: 'text/plain', html: 'text/html', md: 'text/markdown', zip: 'application/zip',
};
export const NATIVE_IMG = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'ico'];

const canEncode = (type) => {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c.toDataURL(type).startsWith(`data:${type}`);
};
const AVIF_OK = canEncode('image/avif');
const WEBP_OK = canEncode('image/webp');

/** @param {string} ext */
export function kindOf(ext) {
  for (const [k, v] of Object.entries(KINDS)) if (v.in.includes(ext)) return k;
  return null;
}
/** @param {{kind: string | null, ext: string}} item @returns {string[]} */
export function outputsFor(item) {
  if (!item.kind || item.kind === 'result') return [];
  let outs = [...KINDS[item.kind].out];
  if (!AVIF_OK) outs = outs.filter((f) => f !== 'avif');
  if (!WEBP_OK) outs = outs.filter((f) => f !== 'webp');
  if (item.kind === 'image' && item.ext === 'gif') outs.push('mp4', 'webm');
  return outs;
}
/** @param {{kind: string | null, ext: string}} item @returns {string} */
export function defaultTarget(item) {
  const e = item.ext;
  switch (item.kind) {
    case 'image': return ['jpg', 'jpeg'].includes(e) ? 'png' : 'jpg';
    case 'video': return e === 'mp4' ? 'mp3' : 'mp4';
    case 'audio': return e === 'mp3' ? 'm4a' : 'mp3';
    case 'pdf': return 'png';
    case 'doc': return 'html';
    default: return '';
  }
}

/** @param {number} n */
export function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
/** @param {string} name */
export const baseName = (name) => name.replace(/\.[^.]+$/, '');
/** @param {string} name */
export const extOf = (name) => (name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class Cancelled extends Error {}
const check = (ctx) => { if (ctx.isCancelled()) throw new Cancelled(ctx.t('cancelled')); };

// ---------- Lazy libraries ----------
let pdfjsP;
function pdfjs() {
  pdfjsP ??= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([m, worker]) => {
    m.GlobalWorkerOptions.workerSrc = worker.default;
    return m;
  });
  return pdfjsP;
}
const pdfLib = () => import('pdf-lib');
const loadZip = () => import('jszip').then((m) => m.default);
const loadHeic = () => import('heic2any').then((m) => m.default);
const loadMammoth = () => import('mammoth/mammoth.browser.js').then((m) => m.default ?? m);

// ---------- ffmpeg.wasm (video/audio) ----------
let ffP = null;
let ffBusy = false;
const ffTail = [];
function getFFmpeg(ctx) {
  if (!ffP) {
    ffP = (async () => {
      ctx.onEngine?.(ctx.t('engineLoading'));
      const ff = new FFmpeg();
      ff.on('log', ({ message }) => {
        ffTail.push(message);
        if (ffTail.length > 40) ffTail.shift();
      });
      const base = new URL(`${import.meta.env.BASE_URL}vendor/ffmpeg-core/`, location.href).href;
      await ff.load({ coreURL: `${base}ffmpeg-core.js`, wasmURL: `${base}ffmpeg-core.wasm` });
      ctx.onEngine?.('');
      return ff;
    })();
    ffP.catch(() => { ffP = null; ctx.onEngine?.(''); });
  }
  return ffP;
}
/** Breekt een lopende ffmpeg-opdracht af (de engine wordt bij de volgende keer opnieuw geladen). */
export function killFFmpeg() {
  if (ffP && ffBusy) {
    ffP.then((ff) => ff.terminate()).catch(() => {});
    ffP = null;
  }
}

async function runFFmpeg(ctx, id, input, inExt, args, outExt, { progress = true } = {}) {
  const ff = await getFFmpeg(ctx);
  const inName = `in_${id}.${inExt}`;
  const outName = `out_${id}.${outExt}`;
  let duration = 0;
  const onLog = ({ message }) => {
    if (!progress) return;
    const d = message.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (d && !duration) duration = +d[1] * 3600 + +d[2] * 60 + +d[3];
    const tm = message.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (tm && duration) ctx.onProgress((+tm[1] * 3600 + +tm[2] * 60 + +tm[3]) / duration);
  };
  ffTail.length = 0;
  ff.on('log', onLog);
  ffBusy = true;
  try {
    await ff.writeFile(inName, new Uint8Array(await input.arrayBuffer()));
    const code = await ff.exec(['-hide_banner', '-i', inName, ...args, '-y', outName]);
    check(ctx);
    if (code !== 0) {
      const why = ffTail.filter((l) => /error|invalid|unknown|not|unsupported/i.test(l)).slice(-2).join(' · ');
      throw new Error(why || ctx.t('errCode', { code }));
    }
    const data = await ff.readFile(outName);
    return new Blob([data], { type: MIME[outExt] || 'application/octet-stream' });
  } catch (e) {
    check(ctx);
    throw e;
  } finally {
    ffBusy = false;
    ff.off('log', onLog);
    await ff.deleteFile(inName).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}

function avArgs(target, o, t) {
  const crf = { high: 20, normal: 23, small: 28 }[o.vidQ];
  const ab = `${o.audBr}k`;
  // libx264 eist even afmetingen
  const scale = o.vidRes ? `scale=-2:'min(${o.vidRes},ih)'` : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  switch (target) {
    case 'mp4':
    case 'mov':
      return ['-vf', scale, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf),
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', ab,
        ...(target === 'mp4' ? ['-movflags', '+faststart'] : [])];
    case 'webm': {
      const [q, br] = { high: [10, '4M'], normal: [18, '2M'], small: [30, '900k'] }[o.vidQ];
      return ['-vf', scale, '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8',
        '-crf', String(q), '-b:v', br, '-c:a', 'libvorbis', '-b:a', ab];
    }
    case 'gif': {
      const w = o.vidRes === 480 ? 480 : 640;
      return ['-vf', `fps=12,scale='min(${w},iw)':-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`,
        '-loop', '0'];
    }
    case 'mp3': return ['-vn', '-c:a', 'libmp3lame', '-b:a', ab];
    case 'wav': return ['-vn', '-c:a', 'pcm_s16le'];
    case 'm4a': return ['-vn', '-c:a', 'aac', '-b:a', ab];
    case 'ogg': return ['-vn', '-c:a', 'libvorbis', '-b:a', ab];
    case 'flac': return ['-vn', '-c:a', 'flac'];
    case 'opus': return ['-vn', '-c:a', 'libopus', '-b:a', `${Math.min(o.audBr, 256)}k`];
  }
  throw new Error(t('errUnknownTarget', { fmt: target }));
}

// ---------- Afbeeldingen ----------
function loadImg(blob, t) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error(t('errDecode'))); };
    img.src = url;
  });
}
async function decodeImage(item, ctx) {
  const { file, ext } = item;
  if (NATIVE_IMG.includes(ext)) {
    try { return await loadImg(file, ctx.t); } catch { /* val terug op ffmpeg */ }
  }
  if (ext === 'heic' || ext === 'heif') {
    try { return await loadImg(file, ctx.t); } catch { /* Safari kan het native, anders: */ }
    const heic2any = await loadHeic();
    let png = await heic2any({ blob: file, toType: 'image/png' });
    if (Array.isArray(png)) png = png[0];
    return loadImg(png, ctx.t);
  }
  const png = await runFFmpeg(ctx, item.id, file, ext, ['-frames:v', '1'], 'png', { progress: false });
  return loadImg(png, ctx.t);
}
function drawImage(img, max, background) {
  let w = img.naturalWidth || 1024;
  let h = img.naturalHeight || 1024;
  if (max && Math.max(w, h) > max) {
    const s = max / Math.max(w, h);
    w = Math.round(w * s);
    h = Math.round(h * s);
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (background) { g.fillStyle = background; g.fillRect(0, 0, w, h); }
  g.drawImage(img, 0, 0, w, h);
  return c;
}
const toBlob = (canvas, type, q, t) => new Promise((res, rej) =>
  canvas.toBlob((b) => (b ? res(b) : rej(new Error(t('errEncode')))), type, q));

const OPAQUE_SRC = ['jpg', 'jpeg', 'heic', 'heif'];
async function imageToPdfPage(pdf, item, o, ctx) {
  const img = await decodeImage(item, ctx);
  const jpgOk = OPAQUE_SRC.includes(item.ext);
  const canvas = drawImage(img, o.imgMax, jpgOk ? '#fff' : null);
  const bytes = new Uint8Array(await (await toBlob(canvas, jpgOk ? 'image/jpeg' : 'image/png', 0.92, ctx.t)).arrayBuffer());
  const embedded = jpgOk ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
  // 1 px = 0,75 pt (96 dpi); PDF-pagina's mogen max. 14400 pt zijn
  const s = Math.min(0.75, 14400 / Math.max(canvas.width, canvas.height));
  const page = pdf.addPage([canvas.width * s, canvas.height * s]);
  page.drawImage(embedded, { x: 0, y: 0, width: canvas.width * s, height: canvas.height * s });
}

// ---------- Converteren ----------
/**
 * @param {{id: number, file?: File, name: string, ext: string, kind: string | null, target: string}} item
 * @param {{imgQ: number, imgMax: number, vidRes: number, vidQ: string, audBr: number, pdfDpi: number}} o
 * @param {{t: (k: string, v?: Record<string, string | number>) => string, onProgress: (p: number | null) => void, isCancelled: () => boolean, onEngine?: (m: string) => void}} ctx
 * @returns {Promise<{blob: Blob, name: string}>}
 */
export async function convert(item, o, ctx) {
  const { t } = ctx;
  const target = item.target;
  const base = baseName(item.name);
  const outName = (ext) => (ext === item.ext ? `${base}-${t('suffixConverted')}.${ext}` : `${base}.${ext}`);

  if (item.kind === 'video' || item.kind === 'audio' || (item.kind === 'image' && ['mp4', 'webm'].includes(target))) {
    const blob = await runFFmpeg(ctx, item.id, item.file, item.ext, avArgs(target, o, t), target);
    return { blob, name: outName(target) };
  }

  if (item.kind === 'image') {
    if (target === 'pdf') {
      const { PDFDocument } = await pdfLib();
      const pdf = await PDFDocument.create();
      await imageToPdfPage(pdf, item, o, ctx);
      return { blob: new Blob([await pdf.save()], { type: MIME.pdf }), name: outName('pdf') };
    }
    const img = await decodeImage(item, ctx);
    ctx.onProgress(0.6);
    const canvas = drawImage(img, o.imgMax, target === 'jpg' ? '#fff' : null);
    const blob = await toBlob(canvas, MIME[target], o.imgQ, t);
    if (blob.type !== MIME[target]) throw new Error(t('errNoEncode', { fmt: target.toUpperCase() }));
    return { blob, name: outName(target) };
  }

  if (item.kind === 'pdf') {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await item.file.arrayBuffer()) }).promise;
    if (target === 'txt') {
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        check(ctx);
        const tc = await (await doc.getPage(i)).getTextContent();
        let line = '';
        for (const it of tc.items) line += it.str + (it.hasEOL ? '\n' : '');
        pages.push(line.trim());
        ctx.onProgress(i / doc.numPages);
      }
      return { blob: new Blob([pages.join('\n\n')], { type: MIME.txt }), name: outName('txt') };
    }
    const files = [];
    const digits = String(doc.numPages).length;
    for (let i = 1; i <= doc.numPages; i++) {
      check(ctx);
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: o.pdfDpi / 72 });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      files.push({ name: `${base}-${String(i).padStart(digits, '0')}.${target}`, blob: await toBlob(c, MIME[target], o.imgQ, t) });
      ctx.onProgress(i / doc.numPages);
    }
    if (files.length === 1) return { blob: files[0].blob, name: `${base}.${target}` };
    return { blob: await zipFiles(files), name: `${base}-${target}.zip` };
  }

  if (item.kind === 'doc') {
    const mammoth = await loadMammoth();
    const arrayBuffer = await item.file.arrayBuffer();
    if (target === 'txt') {
      const r = await mammoth.extractRawText({ arrayBuffer });
      return { blob: new Blob([r.value], { type: MIME.txt }), name: outName('txt') };
    }
    if (target === 'md') {
      const r = await mammoth.convertToMarkdown({ arrayBuffer });
      return { blob: new Blob([r.value], { type: MIME.md }), name: outName('md') };
    }
    const r = await mammoth.convertToHtml({ arrayBuffer });
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(base)}</title>
<style>body{max-width:760px;margin:40px auto;padding:0 16px;font:16px/1.55 Georgia,serif;color:#222}
img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>
</head><body>${r.value}</body></html>`;
    return { blob: new Blob([html], { type: MIME.html }), name: outName('html') };
  }
  throw new Error(t('errUnsupported'));
}

/** Voegt afbeeldingen en PDF's (in volgorde) samen tot één PDF. */
export async function combineToPdf(sources, o, ctx) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.create();
  for (const [n, src] of sources.entries()) {
    check(ctx);
    if (src.kind === 'pdf') {
      const other = await PDFDocument.load(await src.file.arrayBuffer(), { ignoreEncryption: true });
      for (const p of await pdf.copyPages(other, other.getPageIndices())) pdf.addPage(p);
    } else {
      await imageToPdfPage(pdf, src, o, ctx);
    }
    ctx.onProgress((n + 1) / sources.length);
  }
  return new Blob([await pdf.save()], { type: MIME.pdf });
}

/** @param {{name: string, blob: Blob}[]} files */
export async function zipFiles(files) {
  const JSZip = await loadZip();
  const zip = new JSZip();
  const used = new Set();
  for (const f of files) {
    let n = f.name;
    for (let i = 2; used.has(n); i++) n = f.name.replace(/(\.[^.]+)?$/, ` (${i})$1`);
    used.add(n);
    zip.file(n, f.blob);
  }
  return zip.generateAsync({ type: 'blob', mimeType: MIME.zip });
}

/** @param {{blob: Blob, name: string}} result */
export function download({ blob, name }) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
