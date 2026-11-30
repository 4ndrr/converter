// Conversion engine: everything runs in the browser.
//   images → canvas (+ heic2any for HEIC), video/audio → ffmpeg.wasm,
//   PDF → pdf.js / pdf-lib, DOCX → mammoth, ZIP → JSZip.
// The UI passes a ctx: { t, onProgress(p | null), isCancelled(), onEngine(msg) }.
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { convertFont, convertSubtitles, decodePsd, epubToHtml, extractArchive, extractRawPreview, htmlToText, makeTarGz, odtToHtml, orientCanvas, parseData, rtfToHtml, serializeData } from './extra-formats.js';

// ---------- Formats ----------
/** PDF operations that show up as "targets" next to the real output formats. */
export const PDF_TOOLS = ['pdf-compress', 'pdf-split', 'pdf-extract', 'pdf-delete', 'pdf-rot-r', 'pdf-rot-l', 'pdf-rot-180'];
export const isTool = (target) => PDF_TOOLS.includes(target);
/** PDF tools that need a page list ("1-3, 5") typed next to the file. */
export const needsPages = (target) => target === 'pdf-extract' || target === 'pdf-delete';
/** Targets that are actions (shown as words) rather than file formats (shown as "JPG"). */
export const isAction = (target) => isTool(target) || target === 'pdf-print' || target === 'ocr-txt';

/** Camera RAW formats: converted from the JPEG preview the camera embeds in the file. */
export const RAW_EXTS = ['cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'dng', 'orf', 'rw2', 'raf', 'pef', 'srw', '3fr', 'erf', 'kdc', 'mos', 'mrw', 'x3f', 'iiq', 'rwl'];

export const KINDS = {
  image: {
    in: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'heic', 'heif', 'tif', 'tiff', 'ico', 'psd', 'psb', ...RAW_EXTS],
    out: ['jpg', 'png', 'webp', 'avif', 'pdf', 'ico', 'ocr-txt'],
  },
  video: {
    in: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'wmv', 'flv', '3gp', 'mpg', 'mpeg', 'ts', 'mts'],
    out: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'gif', 'webp', 'jpg', 'png', 'mp3', 'wav', 'm4a'],
  },
  audio: {
    in: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus', 'wma', 'aiff', 'aif', 'amr', 'caf'],
    out: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'opus', 'aiff', 'm4r'],
  },
  pdf: { in: ['pdf'], out: ['png', 'jpg', 'txt', 'ocr-txt', ...PDF_TOOLS] },
  doc: { in: ['docx', 'odt', 'rtf', 'epub'], out: ['pdf-print', 'html', 'txt', 'md'] },
  sheet: { in: ['xlsx', 'xls', 'ods', 'numbers', 'csv', 'tsv'], out: ['xlsx', 'csv', 'json', 'ods', 'pdf-print', 'html', 'yaml', 'xml'] },
  data: { in: ['json', 'yaml', 'yml', 'xml'], out: ['json', 'yaml', 'xml', 'csv', 'xlsx'] },
  archive: { in: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'cab', 'iso', 'lzh', 'lha', 'cpio'], out: ['zip', 'tgz'] },
  font: { in: ['ttf', 'otf', 'woff', 'woff2'], out: ['woff2', 'woff', 'ttf'] },
  subtitle: { in: ['srt', 'vtt'], out: ['vtt', 'srt', 'txt'] },
  text: { in: ['txt', 'md', 'markdown'], out: ['pdf', 'html', 'txt'] },
};
export const MIME = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif',
  pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac',
  opus: 'audio/ogg', txt: 'text/plain', html: 'text/html', md: 'text/markdown', zip: 'application/zip',
  ico: 'image/x-icon', csv: 'text/csv', json: 'application/json',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  m4r: 'audio/mp4', aiff: 'audio/aiff', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  srt: 'application/x-subrip', vtt: 'text/vtt',
  yaml: 'application/yaml', xml: 'application/xml', tgz: 'application/gzip',
  ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
};
export const NATIVE_IMG = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'ico'];

const canEncode = (type) => {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    return c.toDataURL(type).startsWith(`data:${type}`);
  } catch {
    return false; // no canvas (e.g. in tests)
  }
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
  if (!WEBP_OK) outs = outs.filter((f) => f !== 'webp');
  if (item.kind === 'image' && item.ext === 'gif') outs.push('mp4', 'webm');
  if (item.kind === 'text' && item.ext === 'txt') outs = outs.filter((f) => f !== 'txt');
  if (item.kind === 'doc' && item.ext !== 'docx') outs = outs.filter((f) => f !== 'md');
  if (['subtitle', 'data', 'archive', 'font'].includes(item.kind)) {
    const same = { yml: 'yaml', otf: 'ttf', tar: '', gz: '' }[item.ext] ?? item.ext;
    outs = outs.filter((f) => f !== same && !(item.kind === 'font' && ['ttf', 'otf'].includes(item.ext) && f === 'ttf'));
  }
  if (item.kind === 'audio' && ['aiff', 'aif'].includes(item.ext)) outs = outs.filter((f) => f !== 'aiff');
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
    case 'sheet': return ['csv', 'tsv', 'json'].includes(e) ? 'xlsx' : 'csv';
    case 'text': return 'pdf';
    case 'subtitle': return e === 'srt' ? 'vtt' : 'srt';
    case 'data': return e === 'json' ? 'xlsx' : 'json';
    case 'archive': return e === 'zip' ? 'tgz' : 'zip';
    case 'font': return ['ttf', 'otf'].includes(e) ? 'woff2' : 'ttf';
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
export function pdfjs() {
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
const loadXlsx = () => import('xlsx');
const loadMarked = () => import('marked').then((m) => m.marked);

// ---------- ffmpeg.wasm (video/audio) ----------
let ffP = null;
let ffBusy = false;
let ffThreads = false;
/** set after the multi-threaded core crashed once; from then on the single-threaded core is used */
let mtFailed = false;
/** ffmpeg.wasm's thread pool: more than 4 threads crashes or hangs, so cap it */
const threadArgs = () => (ffThreads ? ['-threads', String(Math.min(4, navigator.hardwareConcurrency || 4))] : []);
/** true when the multi-threaded ffmpeg core is in use (for diagnostics) */
export const ffmpegThreaded = () => ffThreads;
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
      // Multi-threaded core when the page is cross-origin isolated (SharedArrayBuffer available),
      // otherwise the single-threaded one.
      const vendor = (dir) => new URL(`${import.meta.env.BASE_URL}vendor/${dir}/`, location.href).href;
      const mt = !mtFailed && globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer !== 'undefined';
      try {
        if (!mt) throw new Error('not isolated');
        const base = vendor('ffmpeg-core-mt');
        await ff.load({ coreURL: `${base}ffmpeg-core.js`, wasmURL: `${base}ffmpeg-core.wasm`, workerURL: `${base}ffmpeg-core.worker.js` });
        ffThreads = true;
      } catch {
        const base = vendor('ffmpeg-core');
        await ff.load({ coreURL: `${base}ffmpeg-core.js`, wasmURL: `${base}ffmpeg-core.wasm` });
        ffThreads = false;
      }
      ctx.onEngine?.('');
      return ff;
    })();
    ffP.catch(() => { ffP = null; ctx.onEngine?.(''); });
  }
  return ffP;
}
/** Aborts a running ffmpeg job (the engine is reloaded on next use). */
export function killFFmpeg() {
  if (ffP && ffBusy) resetFFmpeg();
}
/** Throws the current engine away; the next job loads a fresh one. */
function resetFFmpeg() {
  ffP?.then((ff) => ff.terminate()).catch(() => {});
  ffP = null;
}

/** "1:02.5", "62.5", "01:02:03" → seconds, or null when empty/invalid. */
export function parseTime(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!s) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
  return s.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

/** ffmpeg options for the item's trim range, and the resulting duration (for progress). */
function trimArgs(item, t) {
  const start = parseTime(item.trimStart);
  const end = parseTime(item.trimEnd);
  if (Number.isNaN(start) || Number.isNaN(end) || (start != null && end != null && end <= start)) throw new Error(t('errTrim'));
  const args = [];
  if (start) args.push('-ss', String(start));
  if (end != null) args.push('-t', String(end - (start || 0)));
  return { args, duration: end != null ? end - (start || 0) : null, start: start || 0 };
}

async function runFFmpeg(ctx, id, input, inExt, args, outExt, { progress = true, retried = false, trim = null } = {}) {
  const ff = await getFFmpeg(ctx);
  const threaded = ffThreads;
  const inName = `in_${id}.${inExt}`;
  const outName = `out_${id}.${outExt}`;
  let duration = 0;
  const onLog = ({ message }) => {
    if (!progress) return;
    const d = message.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (d && !duration) duration = trim?.duration ?? Math.max(0.1, +d[1] * 3600 + +d[2] * 60 + +d[3] - (trim?.start || 0));
    const tm = message.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (tm && duration) ctx.onProgress((+tm[1] * 3600 + +tm[2] * 60 + +tm[3]) / duration);
  };
  ffTail.length = 0;
  ff.on('log', onLog);
  ffBusy = true;
  try {
    await ff.writeFile(inName, new Uint8Array(await input.arrayBuffer()));
    let code;
    let crashed = false;
    try {
      code = await ff.exec(['-hide_banner', '-i', inName, ...threadArgs(), ...args, '-y', outName]);
    } catch (e) {
      // A crash inside the wasm (e.g. "memory access out of bounds") leaves the engine unusable.
      resetFFmpeg();
      if (threaded && !retried && !ctx.isCancelled()) {
        // Retry once with the single-threaded core, which is slower but more robust.
        mtFailed = true;
        crashed = true;
      } else throw e;
    }
    if (crashed) return await runFFmpeg(ctx, id, input, inExt, args, outExt, { progress, retried: true, trim });
    check(ctx);
    if (code !== 0) {
      // e.g. a silent video converted to MP3: say so in plain words instead of ffmpeg's message
      if (ffTail.some((l) => /does not contain any stream|matches no streams/i.test(l))) throw new Error(ctx.t('errNoStream'));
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
  // libx264 requires even dimensions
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
    case 'webp': { // animated WebP: much smaller than GIF
      const w = o.vidRes === 480 ? 480 : 640;
      return ['-vf', `fps=15,scale='min(${w},iw)':-2:flags=lanczos`, '-c:v', 'libwebp', '-lossless', '0',
        '-q:v', '75', '-loop', '0', '-an'];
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
    case 'aiff': return ['-vn', '-c:a', 'pcm_s16be'];
    // iPhone ringtone: AAC in an MP4 container, at most 40 seconds
    case 'm4r': return ['-vn', '-t', '40', '-c:a', 'aac', '-b:a', ab, '-f', 'ipod'];
    case 'mkv': return ['-vf', scale, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf),
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', ab];
    case 'avi': { // MPEG-4 Part 2 + MP3: plays on old players and TVs
      const vb = { high: '5M', normal: '3M', small: '1500k' }[o.vidQ];
      return ['-vf', scale, '-c:v', 'mpeg4', '-vtag', 'XVID', '-b:v', vb, '-c:a', 'libmp3lame', '-b:a', ab];
    }
    case 'opus': return ['-vn', '-c:a', 'libopus', '-b:a', `${Math.min(o.audBr, 256)}k`];
  }
  throw new Error(t('errUnknownTarget', { fmt: target }));
}

// ---------- Images ----------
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
  if (RAW_EXTS.includes(ext)) {
    const preview = await extractRawPreview(file);
    if (!preview) throw new Error(ctx.t('errRawPreview'));
    const img = await loadImg(preview.jpeg, ctx.t);
    if (preview.orientation <= 1) return img;
    return loadImg(await toBlob(orientCanvas(img, preview.orientation), 'image/png', 1, ctx.t), ctx.t);
  }
  if (ext === 'psd' || ext === 'psb') {
    const canvas = await decodePsd(file);
    if (!canvas) throw new Error(ctx.t('errPsdComposite'));
    return loadImg(await toBlob(canvas, 'image/png', 1, ctx.t), ctx.t);
  }
  if (NATIVE_IMG.includes(ext)) {
    try { return await loadImg(file, ctx.t); } catch { /* fall back to ffmpeg */ }
  }
  if (ext === 'heic' || ext === 'heif') {
    try { return await loadImg(file, ctx.t); } catch { /* Safari decodes it natively; otherwise: */ }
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

/**
 * Draws an image at the size chosen in Settings: original, "max side" (o.imgMax > 0) or an exact
 * width × height (o.imgMax === -1). With an exact size, "cover" crops from the centre to fill it and
 * "contain" fits the whole image inside, padded with the background (or transparent).
 */
function drawSized(img, o, background) {
  if (o.imgMax !== -1 || !(o.imgW > 0 || o.imgH > 0)) return drawImage(img, Math.max(0, o.imgMax), background);
  const iw = img.naturalWidth || 1024;
  const ih = img.naturalHeight || 1024;
  // One side given: scale proportionally to it.
  if (!(o.imgW > 0 && o.imgH > 0)) {
    const s = o.imgW > 0 ? o.imgW / iw : o.imgH / ih;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(iw * s));
    c.height = Math.max(1, Math.round(ih * s));
    const g = c.getContext('2d');
    if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  const c = document.createElement('canvas');
  c.width = o.imgW;
  c.height = o.imgH;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height); }
  const s = o.imgFit === 'contain' ? Math.min(o.imgW / iw, o.imgH / ih) : Math.max(o.imgW / iw, o.imgH / ih);
  const w = iw * s;
  const h = ih * s;
  g.drawImage(img, (o.imgW - w) / 2, (o.imgH - h) / 2, w, h);
  return c;
}

/**
 * Encodes a canvas, and when a maximum file size is set, searches for the highest quality that fits.
 * If even low quality is too big (or the format is lossless, like PNG), the image is scaled down step by step.
 */
async function encodeImage(canvas, type, o, t, encode = (c, q) => toBlob(c, type, q, t)) {
  const limit = (o.maxKB || 0) * 1024;
  let blob = await encode(canvas, o.imgQ);
  if (!limit || blob.size <= limit) return blob;
  const lossy = type !== 'image/png';
  let c = canvas;
  for (let attempt = 0; attempt < 12; attempt++) {
    if (lossy) {
      let lo = 0.3;
      let hi = Math.min(o.imgQ, 0.95);
      let best = null;
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2;
        const b = await encode(c, q);
        if (b.size <= limit) { best = b; lo = q; } else hi = q;
      }
      if (best) return best;
    }
    // Still too big: shrink by 15% and try again.
    const smaller = document.createElement('canvas');
    smaller.width = Math.max(1, Math.round(c.width * 0.85));
    smaller.height = Math.max(1, Math.round(c.height * 0.85));
    const g = smaller.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, 0, 0, smaller.width, smaller.height);
    c = smaller;
    blob = await encode(c, lossy ? 0.3 : 1);
    if (blob.size <= limit) return blob;
  }
  return blob;
}

const OPAQUE_SRC = ['jpg', 'jpeg', 'heic', 'heif'];
async function imageToPdfPage(pdf, item, o, ctx) {
  const img = await decodeImage(item, ctx);
  const jpgOk = OPAQUE_SRC.includes(item.ext);
  const canvas = drawSized(img, o, jpgOk ? '#fff' : null);
  const bytes = new Uint8Array(await (await toBlob(canvas, jpgOk ? 'image/jpeg' : 'image/png', 0.92, ctx.t)).arrayBuffer());
  const embedded = jpgOk ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
  // 1 px = 0.75 pt (96 dpi); PDF pages may be at most 14400 pt
  const s = Math.min(0.75, 14400 / Math.max(canvas.width, canvas.height));
  const page = pdf.addPage([canvas.width * s, canvas.height * s]);
  page.drawImage(embedded, { x: 0, y: 0, width: canvas.width * s, height: canvas.height * s });
}

// ---------- Spreadsheets (SheetJS) ----------
const cellValue = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);

async function readWorkbook(item, XLSX, t) {
  if (item.kind === 'data') {
    let data = await parseData(await item.file.text(), item.ext, t);
    // Structured files often wrap their rows (e.g. <orders><order>…</order></orders>): unwrap single keys.
    while (data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length === 1
      && !Object.values(data).some(Array.isArray) && typeof Object.values(data)[0] === 'object') data = Object.values(data)[0];
    if (data && typeof data === 'object' && !Array.isArray(data) && !Object.values(data).some(Array.isArray)) data = [data];
    const wb = XLSX.utils.book_new();
    const addSheet = (rows, name) => {
      if (!Array.isArray(rows) || !rows.length) return;
      const ws = rows.every(Array.isArray)
        ? XLSX.utils.aoa_to_sheet(rows.map((r) => r.map(cellValue)))
        : rows.every((r) => r && typeof r === 'object')
          ? XLSX.utils.json_to_sheet(rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cellValue(v)]))))
          : XLSX.utils.aoa_to_sheet(rows.map((v) => [cellValue(v)]));
      XLSX.utils.book_append_sheet(wb, ws, String(name).slice(0, 31) || 'Sheet1');
    };
    if (Array.isArray(data)) addSheet(data, 'Sheet1');
    else if (data && typeof data === 'object') for (const [k, v] of Object.entries(data)) addSheet(v, k);
    return wb;
  }
  if (item.ext === 'csv' || item.ext === 'tsv') {
    return XLSX.read(await item.file.text(), { type: 'string', ...(item.ext === 'tsv' ? { FS: '\t' } : {}) });
  }
  return XLSX.read(new Uint8Array(await item.file.arrayBuffer()), { type: 'array' });
}

async function convertSheet(item, target, base, outName, t) {
  const XLSX = await loadXlsx();
  const wb = await readWorkbook(item, XLSX, t);
  const names = wb.SheetNames.filter((n) => {
    const ref = wb.Sheets[n]['!ref'];
    return ref && XLSX.utils.decode_range(ref).e.r >= 0;
  });
  if (!names.length) throw new Error(t('errSheetEmpty'));
  if (target === 'xlsx' || target === 'ods') {
    const out = XLSX.write(wb, { bookType: target, type: 'array' });
    return { blob: new Blob([out], { type: MIME[target] }), name: outName(target) };
  }
  if (target === 'json' || target === 'yaml' || target === 'xml') {
    const rows = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null });
    let data = names.length === 1 ? rows(names[0]) : Object.fromEntries(names.map((n) => [n, rows(n)]));
    if (target === 'xml') data = names.length === 1 ? { rows: { row: data } } : { workbook: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, { row: v }])) };
    return { blob: new Blob([await serializeData(data, target)], { type: MIME[target] }), name: outName(target) };
  }
  if (target === 'html' || target === 'pdf-print') {
    const print = target === 'pdf-print';
    const tables = names.map((n) => `<section class="sheet">${names.length > 1 ? `<h2>${esc(n)}</h2>` : ''}${
      XLSX.utils.sheet_to_html(wb.Sheets[n], { header: '', footer: '' })}</section>`).join('\n');
    const style = `${print ? '@page{size:A4 landscape;margin:1.2cm}body{margin:0;font:9pt/1.35 system-ui,sans-serif}' : 'body{margin:24px;font:14px/1.4 system-ui,sans-serif}'}
table{border-collapse:collapse;margin-bottom:1.5em}td,th{border:1px solid #bbb;padding:3px 6px;vertical-align:top}
tr:first-child td{font-weight:600;background:#f3f3f3}tr{break-inside:avoid}h2{font-size:1.1em;margin:0 0 .5em}
.sheet+.sheet{${print ? 'break-before:page' : 'margin-top:2em'}}`;
    return { blob: new Blob([htmlPage(base, tables, style)], { type: MIME.html }), name: outName('html'), print };
  }
  // CSV: one file per sheet (ZIP when there are several)
  const files = names.map((n) => ({
    name: names.length === 1 ? outName('csv') : `${base}-${n.replace(/[\\/:*?"<>|]/g, '_')}.csv`,
    blob: new Blob(['﻿' + XLSX.utils.sheet_to_csv(wb.Sheets[n])], { type: MIME.csv }), // BOM so Excel reads UTF-8
  }));
  if (files.length === 1) return files[0];
  return { blob: await zipFiles(files), name: `${base}-csv.zip` };
}

// ---------- PDF tools ----------
/** Parses "1-3, 5, 8-" into 0-based page indexes (in the order given). */
export function parsePageRanges(text, count) {
  const out = [];
  for (const part of String(text || '').split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*[-–]\s*(\d*)$/);
    let from;
    let to;
    if (m) {
      from = m[1] ? +m[1] : 1;
      to = m[2] ? +m[2] : count;
    } else if (/^\d+$/.test(part)) {
      from = to = +part;
    } else return [];
    if (from < 1 || to < from || from > count) return [];
    for (let p = from; p <= Math.min(to, count); p++) out.push(p - 1);
  }
  return out;
}

/**
 * Makes a PDF smaller by re-drawing every page as a compressed JPEG (like a scan). Text is no longer
 * selectable. When that doesn't help (text-only PDFs), a lossless re-save is tried instead.
 */
async function compressPdf(item, base, ctx) {
  const DPI = 120;
  const QUALITY = 0.62;
  const bytes = new Uint8Array(await item.file.arrayBuffer());
  const [lib, { PDFDocument }] = await Promise.all([pdfjs(), pdfLib()]);
  // pdf.js hands its buffer to a worker (which empties it), so give it a copy
  const doc = await lib.getDocument({ data: bytes.slice() }).promise;
  const out = await PDFDocument.create();
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      check(ctx);
      const page = await doc.getPage(i);
      const size = page.getViewport({ scale: 1 }); // in points, rotation included
      const vp = page.getViewport({ scale: DPI / 72 });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      const jpg = await out.embedJpg(new Uint8Array(await (await toBlob(c, MIME.jpg, QUALITY, ctx.t)).arrayBuffer()));
      c.width = c.height = 0; // free the canvas memory right away
      out.addPage([size.width, size.height]).drawImage(jpg, { x: 0, y: 0, width: size.width, height: size.height });
      page.cleanup();
      ctx.onProgress((i / doc.numPages) * 0.95);
    }
  } finally {
    await doc.destroy();
  }
  let blob = new Blob([await out.save()], { type: MIME.pdf });
  if (blob.size >= bytes.length) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    blob = new Blob([await src.save({ useObjectStreams: true })], { type: MIME.pdf });
    if (blob.size >= bytes.length) throw new Error(ctx.t('errNoSmaller'));
  }
  return { blob, name: `${base}-${ctx.t('suffixCompressed')}.pdf` };
}

/**
 * Builds a new PDF from the page editor: pages in the chosen order, each with an extra rotation and
 * optional signature stamps. Stamp positions are fractions of the page as it is shown (rotation
 * included): u/v = left/top edge, w = width.
 * @param {File} file
 * @param {{index: number, rotate: number, stamps: {u: number, v: number, w: number}[]}[]} pages
 * @param {{png: Uint8Array, aspect: number} | null} signature
 */
export async function buildEditedPdf(file, pages, signature) {
  const { PDFDocument, degrees } = await pdfLib();
  const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, pages.map((p) => p.index));
  const sig = signature && pages.some((p) => p.stamps.length) ? await out.embedPng(signature.png) : null;
  copied.forEach((page, n) => {
    const spec = pages[n];
    const r = (((Math.round((page.getRotation().angle + spec.rotate) / 90) * 90) % 360) + 360) % 360;
    page.setRotation(degrees(r));
    out.addPage(page);
    if (!sig) return;
    const { x: bx, y: by, width: W, height: H } = page.getCropBox();
    const swap = r === 90 || r === 270;
    const dw = swap ? H : W; // size of the page as shown
    const dh = swap ? W : H;
    for (const s of spec.stamps) {
      const w = s.w * dw;
      const h = w / signature.aspect;
      // bottom-left corner of the stamp as shown, mapped back to the unrotated page (origin bottom-left)
      const dx = s.u * dw;
      const dy = s.v * dh + h;
      const [x, y] = r === 0 ? [dx, H - dy] : r === 90 ? [dy, dx] : r === 180 ? [W - dx, dy] : [W - dy, H - dx];
      page.drawImage(sig, { x: bx + x, y: by + y, width: w, height: h, rotate: degrees(r) });
    }
  });
  return new Blob([await out.save()], { type: MIME.pdf });
}

async function convertPdfTool(item, target, base, outName, ctx) {
  const { PDFDocument, degrees } = await pdfLib();
  const src = await PDFDocument.load(await item.file.arrayBuffer(), { ignoreEncryption: true });
  const count = src.getPageCount();
  const save = async (doc) => new Blob([await doc.save()], { type: MIME.pdf });

  if (target === 'pdf-split') {
    const digits = String(count).length;
    const files = [];
    for (let i = 0; i < count; i++) {
      check(ctx);
      const doc = await PDFDocument.create();
      const [page] = await doc.copyPages(src, [i]);
      doc.addPage(page);
      files.push({ name: `${base}-${String(i + 1).padStart(digits, '0')}.pdf`, blob: await save(doc) });
      ctx.onProgress((i + 1) / count);
    }
    if (files.length === 1) return files[0];
    return { blob: await zipFiles(files), name: `${base}-pages.zip` };
  }
  if (target === 'pdf-extract') {
    const pages = parsePageRanges(item.pages, count);
    if (!pages.length) throw new Error(ctx.t('errPages'));
    const doc = await PDFDocument.create();
    for (const p of await doc.copyPages(src, pages)) doc.addPage(p);
    const label = String(item.pages).replace(/\s+/g, '').replace(/[\\/:*?"<>|]/g, '_');
    return { blob: await save(doc), name: `${base} (${label}).pdf` };
  }
  if (target === 'pdf-delete') {
    const drop = new Set(parsePageRanges(item.pages, count));
    if (!drop.size) throw new Error(ctx.t('errPages'));
    if (drop.size >= count) throw new Error(ctx.t('errDeleteAll'));
    for (let i = count - 1; i >= 0; i--) if (drop.has(i)) src.removePage(i);
    return { blob: await save(src), name: outName('pdf') };
  }
  const turn = { 'pdf-rot-r': 90, 'pdf-rot-l': 270, 'pdf-rot-180': 180 }[target];
  for (const page of src.getPages()) page.setRotation(degrees((page.getRotation().angle + turn) % 360));
  return { blob: await save(src), name: outName('pdf') };
}

// ---------- ICO (favicon) ----------
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
async function imageToIco(img, t) {
  const w = img.naturalWidth || 1024;
  const h = img.naturalHeight || 1024;
  const pngs = [];
  for (const size of ICO_SIZES) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    const s = Math.min(size / w, size / h); // fit inside a square, keep transparency around it
    g.drawImage(img, (size - w * s) / 2, (size - h * s) / 2, w * s, h * s);
    pngs.push(new Uint8Array(await (await toBlob(c, 'image/png', 1, t)).arrayBuffer()));
  }
  // ICO container with PNG-compressed entries (supported everywhere since Windows Vista)
  const header = 6 + 16 * pngs.length;
  const total = header + pngs.reduce((n, p) => n + p.length, 0);
  const buf = new Uint8Array(total);
  const v = new DataView(buf.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, pngs.length, true);
  let offset = header;
  pngs.forEach((png, i) => {
    const e = 6 + 16 * i;
    const size = ICO_SIZES[i];
    v.setUint8(e, size >= 256 ? 0 : size);
    v.setUint8(e + 1, size >= 256 ? 0 : size);
    v.setUint16(e + 4, 1, true); // colour planes
    v.setUint16(e + 6, 32, true); // bits per pixel
    v.setUint32(e + 8, png.length, true);
    v.setUint32(e + 12, offset, true);
    buf.set(png, offset);
    offset += png.length;
  });
  return new Blob([buf], { type: MIME.ico });
}

// ---------- Text / Markdown ----------
/** Turns Markdown (or plain text) into simple blocks for the PDF/TXT writers. */
async function textBlocks(item) {
  const raw = (await item.file.text()).replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  if (item.ext === 'txt') return raw.split('\n').map((line) => ({ type: 'line', text: line }));
  const marked = await loadMarked();
  const plain = (tokens = []) => tokens.map((tk) => {
    if (tk.type === 'br') return '\n';
    if (tk.type === 'image') return tk.text || '';
    if (tk.type === 'html') return tk.text.replace(/<[^>]+>/g, '');
    if (tk.tokens) return plain(tk.tokens);
    return tk.text ?? '';
  }).join('');
  const blocks = [];
  const walk = (tokens, depth = 0) => {
    for (const tk of tokens) {
      switch (tk.type) {
        case 'heading': blocks.push({ type: 'h', level: tk.depth, text: plain(tk.tokens) }); break;
        case 'paragraph': blocks.push({ type: 'p', text: plain(tk.tokens), depth }); break;
        case 'text': blocks.push({ type: 'p', text: tk.tokens ? plain(tk.tokens) : tk.text, depth }); break;
        case 'code': blocks.push({ type: 'code', text: tk.text }); break;
        case 'blockquote': blocks.push({ type: 'quote', text: plain(tk.tokens?.flatMap((x) => x.tokens ?? [x])) }); break;
        case 'hr': blocks.push({ type: 'hr' }); break;
        case 'list':
          tk.items.forEach((li, i) => {
            const marker = tk.ordered ? `${(Number(tk.start) || 1) + i}.` : '•';
            const [first, ...rest] = li.tokens;
            const firstText = first ? (first.tokens ? plain(first.tokens) : first.text ?? '') : '';
            blocks.push({ type: 'li', marker: li.task ? (li.checked ? '☑' : '☐') : marker, text: firstText, depth });
            walk(rest, depth + 1);
          });
          break;
        case 'table': {
          const row = (cells) => cells.map((c) => plain(c.tokens)).join('  |  ');
          blocks.push({ type: 'p', text: row(tk.header), bold: true, depth });
          for (const r of tk.rows) blocks.push({ type: 'p', text: row(r), depth });
          break;
        }
        case 'html': if (tk.text.trim()) blocks.push({ type: 'p', text: tk.text.replace(/<[^>]+>/g, '').trim(), depth }); break;
        default: break;
      }
    }
  };
  walk(marked.lexer(raw));
  return blocks;
}

/**
 * Fonts for text PDFs. Text that fits the standard PDF fonts (Western European) uses those, which keeps
 * the file tiny. Anything else (Polish, Turkish, Greek, Cyrillic, …) embeds Noto Sans — in full, because
 * pdf-lib's font subsetting garbles these fonts — and only the variants the document actually uses.
 */
async function pdfFonts(doc, StandardFonts, blocks) {
  const standard = {
    body: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
  const inStandard = (ch) => { try { standard.body.widthOfTextAtSize(ch, 10); return true; } catch { return false; } };
  // Only switch to Noto for characters it actually adds: Latin Extended, Greek, Cyrillic.
  // (Symbols like → and emoji/CJK aren't in Noto Sans either; they get replaced regardless.)
  const text = blocks.map((b) => `${b.marker ?? ''}${b.text ?? ''}`).join('');
  const needsNoto = [...new Set(text)].some((ch) => /[\u0100-\u052F\u1E00-\u1EFF]/u.test(ch) && !inStandard(ch));
  if (!needsNoto) return standard;

  const needBold = blocks.some((b) => b.type === 'h' || b.bold);
  const needMono = blocks.some((b) => b.type === 'code');
  try {
    const [{ default: fontkit }, regular, bold, mono] = await Promise.all([
      import('@pdf-lib/fontkit'),
      import('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url'),
      needBold ? import('@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf?url') : null,
      needMono ? import('@expo-google-fonts/noto-sans-mono/400Regular/NotoSansMono_400Regular.ttf?url') : null,
    ]);
    doc.registerFontkit(fontkit);
    const embed = async (m) => (m ? doc.embedFont(await (await fetch(m.default)).arrayBuffer(), { subset: false }) : null);
    const [body, b, m] = await Promise.all([embed(regular), embed(bold), embed(mono)]);
    return { body, bold: b ?? standard.bold, mono: m ?? standard.mono };
  } catch (e) {
    console.warn('Noto fonts unavailable, using standard PDF fonts', e);
    return standard;
  }
}

async function textToPdf(blocks, title) {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib();
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const fonts = await pdfFonts(doc, StandardFonts, blocks);
  // Characters the font doesn't have (emoji, CJK, …) are replaced instead of drawn as empty boxes.
  const charsets = new Map(Object.values(fonts).map((f) => [f, new Set(f.getCharacterSet())]));
  const safe = (font, text) => [...text].map((ch) => {
    if (ch === '\n' || ch === ' ' || charsets.get(font).has(ch.codePointAt(0))) return ch;
    if (/\p{Extended_Pictographic}|\uFE0F|\u200D/u.test(ch)) return ''; // emoji: drop instead of "?"
    const alt = { '☑': '[x]', '☐': '[ ]', '→': '->', '←': '<-', '✓': 'v', '\t': '    ' }[ch];
    return alt ?? '?';
  }).join('');

  const W = 595.28;
  const H = 841.89;
  const M = 56;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const newPage = () => { page = doc.addPage([W, H]); y = H - M; };
  const ensure = (h) => { if (y - h < M) newPage(); };

  const wrap = (text, font, size, width) => {
    const lines = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const tryLine = line + word;
        if (font.widthOfTextAtSize(tryLine, size) <= width) { line = tryLine; continue; }
        if (line.trim()) lines.push(line.trimEnd());
        line = word.trimStart();
        while (font.widthOfTextAtSize(line, size) > width) { // a single very long word
          let cut = line.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  };
  const write = (text, { font = fonts.body, size = 11, lead = size * 1.4, x = M, color = rgb(0.1, 0.1, 0.1), after = 6 } = {}) => {
    const t = safe(font, text);
    for (const line of wrap(t, font, size, W - M - x)) {
      ensure(lead);
      y -= lead;
      page.drawText(line, { x, y: y + (lead - size) / 2, size, font, color });
    }
    y -= after;
  };

  for (const b of blocks) {
    const indent = M + (b.depth || 0) * 16;
    switch (b.type) {
      case 'h': {
        const size = [22, 17, 14, 12, 11, 11][b.level - 1] ?? 11;
        y -= b.level <= 2 ? 8 : 4;
        write(b.text, { font: fonts.bold, size, after: 4 });
        break;
      }
      case 'p': write(b.text, { x: indent, font: b.bold ? fonts.bold : fonts.body }); break;
      case 'line': write(b.text || ' ', { after: 0 }); break;
      case 'li': {
        ensure(15);
        page.drawText(safe(fonts.body, b.marker), { x: indent, y: y - 12, size: 11, font: fonts.body });
        write(b.text, { x: indent + 16, after: 3 });
        break;
      }
      case 'quote': {
        const top = y;
        write(b.text, { x: M + 14, color: rgb(0.4, 0.4, 0.4) });
        if (y < top) page.drawLine({ start: { x: M + 3, y: Math.min(top, H - M) - 2 }, end: { x: M + 3, y: y + 4 }, thickness: 2, color: rgb(0.82, 0.82, 0.82) });
        break;
      }
      case 'code':
        for (const line of b.text.split('\n')) write(line || ' ', { font: fonts.mono, size: 9.5, x: M + 10, after: 0 });
        y -= 8;
        break;
      case 'hr':
        ensure(14);
        y -= 7;
        page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: rgb(0.75, 0.75, 0.75) });
        y -= 7;
        break;
    }
  }
  return new Blob([await doc.save()], { type: MIME.pdf });
}

const HTML_STYLE = `body{max-width:760px;margin:40px auto;padding:0 16px;font:16px/1.6 system-ui,sans-serif;color:#222}
img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}
pre{background:#f5f5f5;padding:12px;border-radius:6px;overflow:auto}code{font:14px ui-monospace,monospace}
blockquote{margin:0;padding-left:14px;border-left:3px solid #ddd;color:#555}`;
const htmlPage = (title, body, style = HTML_STYLE) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>${style}</style>
</head><body>${body}</body></html>`;

async function convertText(item, target, base, outName) {
  if (target === 'html') {
    const raw = await item.file.text();
    const body = item.ext === 'txt'
      ? `<pre style="white-space:pre-wrap;background:none;padding:0">${esc(raw)}</pre>`
      : await (await loadMarked()).parse(raw);
    return { blob: new Blob([htmlPage(base, body)], { type: MIME.html }), name: outName('html') };
  }
  const blocks = await textBlocks(item);
  if (target === 'pdf') return { blob: await textToPdf(blocks, base), name: outName('pdf') };
  // Markdown → plain text
  const txt = blocks.map((b) => {
    const pad = '  '.repeat(b.depth || 0);
    if (b.type === 'li') return `${pad}${b.marker} ${b.text}`;
    if (b.type === 'hr') return '----';
    return pad + (b.text ?? '');
  }).join('\n\n');
  return { blob: new Blob([txt], { type: MIME.txt }), name: outName('txt') };
}

// ---------- OCR (Tesseract) ----------
/** Tesseract language codes for the UI languages; English is always added as a fallback. */
const OCR_LANGS = { en: 'eng', nl: 'nld', fr: 'fra', de: 'deu', es: 'spa' };
let ocr = null; // { worker, lang }
let ocrProgress = () => {};

async function getOcr(lang, ctx) {
  if (ocr?.lang === lang) return ocr.worker;
  if (ocr) { await ocr.worker.terminate().catch(() => {}); ocr = null; }
  const { createWorker } = await import('tesseract.js');
  const base = new URL(`${import.meta.env.BASE_URL}vendor/tesseract/`, location.href).href;
  ctx.onEngine?.(ctx.t('ocrLoading'));
  try {
    const worker = await createWorker(lang.split('+'), 1 /* LSTM only */, {
      workerPath: `${base}worker.min.js`,
      corePath: `${base}core`,
      workerBlobURL: false,
      logger: (m) => { if (m.status === 'recognizing text') ocrProgress(m.progress); },
    });
    ocr = { worker, lang };
    return worker;
  } finally {
    ctx.onEngine?.('');
  }
}

/** Recognises text in canvases (one per page), reporting progress across all of them. */
async function ocrCanvases(canvases, o, ctx) {
  const lang = [...new Set([OCR_LANGS[o.lang] ?? 'eng', 'eng'])].join('+');
  const worker = await getOcr(lang, ctx);
  const pages = [];
  for (const [i, c] of canvases.entries()) {
    check(ctx);
    ocrProgress = (p) => ctx.onProgress((i + p) / canvases.length);
    const { data } = await worker.recognize(c);
    pages.push(data.text.trim());
  }
  ocrProgress = () => {};
  return pages;
}

// ---------- Converting ----------
/**
 * @param {{id: number, file?: File, name: string, ext: string, kind: string | null, target: string, pages?: string}} item
 * @param {{imgQ: number, imgMax: number, vidRes: number, vidQ: string, audBr: number, pdfDpi: number, frameAt: number}} o
 * @param {{t: (k: string, v?: Record<string, string | number>) => string, onProgress: (p: number | null) => void, isCancelled: () => boolean, onEngine?: (m: string) => void}} ctx
 * @returns {Promise<{blob: Blob, name: string, print?: boolean}>}
 */
export async function convert(item, o, ctx) {
  const { t } = ctx;
  const target = item.target;
  const base = baseName(item.name);
  const outName = (ext) => (ext === item.ext ? `${base}-${t('suffixConverted')}.${ext}` : `${base}.${ext}`);

  if (target === 'pdf-compress') return compressPdf(item, base, ctx);
  if (isTool(target)) return convertPdfTool(item, target, base, outName, ctx);
  if (item.kind === 'sheet') return convertSheet(item, target, base, outName, t);
  if (item.kind === 'data') {
    if (target === 'csv' || target === 'xlsx') return convertSheet(item, target, base, outName, t);
    const value = await parseData(await item.file.text(), item.ext, t);
    return { blob: new Blob([await serializeData(value, target)], { type: MIME[target] }), name: outName(target) };
  }
  if (item.kind === 'archive') {
    const name = base.replace(/\.tar$/i, '');
    const res = await extractArchive(item.file, name, t);
    if (res.single) return res.single; // a plain .gz/.bz2/.xz of one file: just decompress it
    ctx.onProgress(0.7);
    if (target === 'tgz') return { blob: await makeTarGz(res.files), name: `${name}.tgz` };
    return { blob: await zipFiles(res.files), name: name + (item.ext === 'zip' ? `-${t('suffixConverted')}` : '') + '.zip' };
  }
  if (item.kind === 'font') {
    const { data, ext } = await convertFont(item.file, target, t);
    return { blob: new Blob([data], { type: MIME[ext] }), name: ext === item.ext ? `${base}-${t('suffixConverted')}.${ext}` : `${base}.${ext}` };
  }
  if (item.kind === 'text') return convertText(item, target, base, outName);

  // Video → still frame (JPG/PNG) at the chosen moment; falls back to the first frame for short clips.
  // (Always extracted as PNG: ffmpeg.wasm's JPEG encoder crashes on quality options; the canvas
  // then makes the JPG, which also honours the quality setting.)
  if (item.kind === 'video' && (target === 'jpg' || target === 'png')) {
    const frame = (at) => runFFmpeg(ctx, item.id, item.file, item.ext,
      ['-ss', String(at), '-frames:v', '1', '-update', '1'], 'png', { progress: false });
    let png = null;
    if (o.frameAt > 0) png = await frame(o.frameAt).catch((e) => { if (e instanceof Cancelled) throw e; return null; });
    if (!png || !png.size) png = await frame(0);
    if (target === 'png') return { blob: png, name: outName('png') };
    const canvas = drawImage(await loadImg(png, t), 0, '#fff');
    return { blob: await toBlob(canvas, MIME.jpg, o.imgQ, t), name: outName('jpg') };
  }

  const animatedWebp = item.kind === 'image' && item.ext === 'gif' && target === 'webp';
  if (item.kind === 'video' || item.kind === 'audio' || animatedWebp || (item.kind === 'image' && ['mp4', 'webm'].includes(target))) {
    const trim = item.kind === 'image' ? null : trimArgs(item, t);
    const blob = await runFFmpeg(ctx, item.id, item.file, item.ext, [...(trim?.args ?? []), ...avArgs(target, o, t)], target, { trim });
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
    if (target === 'ico') return { blob: await imageToIco(img, t), name: outName('ico') };
    if (target === 'ocr-txt') {
      const [text] = await ocrCanvases([drawImage(img, 0, '#fff')], o, ctx);
      return { blob: new Blob([text + '\n'], { type: MIME.txt }), name: `${base}.txt` };
    }
    // Re-drawing on a canvas also drops all metadata (EXIF: GPS location, camera, date).
    const canvas = drawSized(img, o, target === 'jpg' ? '#fff' : null);
    if (target === 'avif' && !AVIF_OK) {
      // Chrome/Edge can show AVIF but not create it via canvas: use a WebAssembly encoder instead.
      const { default: encodeAvif } = await import('@jsquash/avif/encode.js');
      // The quality slider is on a JPEG scale; AVIF needs lower numbers for the same visual quality.
      const avif = async (c, q) => new Blob([await encodeAvif(c.getContext('2d').getImageData(0, 0, c.width, c.height),
        { quality: Math.max(5, Math.round(q * 100) - 25), speed: 8 })], { type: MIME.avif });
      return { blob: await encodeImage(canvas, MIME.avif, o, t, avif), name: outName('avif') };
    }
    const blob = await encodeImage(canvas, MIME[target], o, t);
    if (blob.type !== MIME[target]) throw new Error(t('errNoEncode', { fmt: target.toUpperCase() }));
    return { blob, name: outName(target) };
  }

  if (item.kind === 'pdf') {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await item.file.arrayBuffer()) }).promise;
    if (target === 'ocr-txt') {
      // Scanned PDFs: render each page at 200 dpi and read the text with OCR, one page at a time.
      const texts = [];
      for (let i = 1; i <= doc.numPages; i++) {
        check(ctx);
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: 200 / 72 });
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        const pageCtx = { ...ctx, onProgress: (p) => ctx.onProgress((i - 1 + (p ?? 0)) / doc.numPages) };
        const [text] = await ocrCanvases([c], o, pageCtx);
        texts.push(doc.numPages > 1 ? `--- ${i} ---\n${text}` : text);
      }
      return { blob: new Blob([texts.join('\n\n') + '\n'], { type: MIME.txt }), name: `${base}.txt` };
    }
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

  if (item.kind === 'subtitle') {
    const out = convertSubtitles(await item.file.text(), item.ext, target);
    return { blob: new Blob([out], { type: MIME[target] + ';charset=utf-8' }), name: outName(target) };
  }

  if (item.kind === 'doc') {
    let bodyHtml;
    let title = base;
    if (item.ext === 'docx') {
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
      bodyHtml = (await mammoth.convertToHtml({ arrayBuffer })).value;
    } else if (item.ext === 'odt') {
      bodyHtml = await odtToHtml(item.file);
    } else if (item.ext === 'rtf') {
      bodyHtml = rtfToHtml(await item.file.text());
    } else {
      const book = await epubToHtml(item.file);
      bodyHtml = book.body;
      title = book.title || base;
    }
    if (target === 'txt') return { blob: new Blob([htmlToText(bodyHtml)], { type: MIME.txt }), name: outName('txt') };
    const r = { value: bodyHtml };
    const print = target === 'pdf-print';
    // For printing: A4 pages with normal margins, no centred web layout, tables not split mid-row.
    const style = print
      ? `@page{size:A4;margin:2cm}body{margin:0;font:11pt/1.5 Georgia,serif;color:#000}
img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #999;padding:3pt 6pt}
tr,img{break-inside:avoid}h1,h2,h3{break-after:avoid}`
      : `body{max-width:760px;margin:40px auto;padding:0 16px;font:16px/1.55 Georgia,serif;color:#222}
img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}`;
    const html = htmlPage(title, r.value, style + (item.ext === 'epub' ? '\n.chapter+.chapter{break-before:page;margin-top:2em}' : ''));
    // "PDF (print)" returns the HTML; the UI opens it in the print dialog ("Save as PDF").
    return { blob: new Blob([html], { type: MIME.html }), name: outName('html'), print };
  }
  throw new Error(t('errUnsupported'));
}

/**
 * Turns several images into an animated GIF or an MP4 slideshow (each image shown `o.slideSec` seconds).
 * Images keep their aspect ratio on a canvas the size of the first one (max 1280 px for video, 640 for GIF).
 * @param {'gif' | 'mp4'} format
 */
export async function makeSlideshow(sources, format, o, ctx) {
  const ff = await getFFmpeg(ctx);
  const max = format === 'gif' ? 640 : 1280;
  const first = await decodeImage(sources[0], ctx);
  const s0 = Math.min(1, max / (first.naturalWidth || max), max / (first.naturalHeight || max));
  const W = Math.max(2, Math.round(((first.naturalWidth || max) * s0) / 2) * 2); // even sizes for H.264
  const H = Math.max(2, Math.round(((first.naturalHeight || max) * s0) / 2) * 2);
  const names = [];
  ffBusy = true;
  try {
    for (const [i, src] of sources.entries()) {
      check(ctx);
      const img = i === 0 ? first : await decodeImage(src, ctx);
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = format === 'gif' ? '#ffffff' : '#000000';
      g.fillRect(0, 0, W, H);
      const iw = img.naturalWidth || W;
      const ih = img.naturalHeight || H;
      const sc = Math.min(W / iw, H / ih);
      g.drawImage(img, (W - iw * sc) / 2, (H - ih * sc) / 2, iw * sc, ih * sc);
      const name = `slide_${String(i).padStart(4, '0')}.png`;
      await ff.writeFile(name, new Uint8Array(await (await toBlob(c, 'image/png', 1, ctx.t)).arrayBuffer()));
      names.push(name);
      ctx.onProgress(((i + 1) / sources.length) * 0.6);
    }
    const out = `slides.${format}`;
    const rate = `1/${o.slideSec}`;
    const args = format === 'gif'
      ? ['-framerate', rate, '-i', 'slide_%04d.png', ...threadArgs(), '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', '-y', out]
      : ['-framerate', rate, '-i', 'slide_%04d.png', ...threadArgs(), '-c:v', 'libx264', '-preset', 'veryfast', '-r', '25',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-y', out];
    let code;
    try { code = await ff.exec(args); } catch (e) { resetFFmpeg(); throw e; }
    check(ctx);
    if (code !== 0) throw new Error(ctx.t('errCode', { code }));
    const data = await ff.readFile(out);
    await ff.deleteFile(out).catch(() => {});
    ctx.onProgress(1);
    return new Blob([data], { type: MIME[format] });
  } finally {
    ffBusy = false;
    for (const n of names) await ff.deleteFile(n).catch(() => {});
  }
}

/** Merges images and PDFs (in order) into a single PDF. */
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

/**
 * Opens HTML in the browser's print dialog (where "Save as PDF" is available).
 * Resolves when the dialog closes. The page title becomes the suggested PDF file name.
 * @param {Blob} blob
 */
export async function printHtml(blob) {
  const html = await blob.text();
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = html;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      setTimeout(() => frame.remove(), 1000);
      resolve();
    };
    frame.onload = () => {
      const w = frame.contentWindow;
      w.addEventListener('afterprint', finish, { once: true });
      w.focus();
      w.print(); // blocks in most browsers until the dialog is closed
      setTimeout(finish, 1000);
    };
    document.body.append(frame);
  });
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
