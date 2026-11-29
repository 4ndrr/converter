import { FFmpeg } from './vendor/ffmpeg/index.js';

// ---------- Formaten ----------
const KINDS = {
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
const KIND_LABEL = { image: 'IMG', video: 'VID', audio: 'AUD', pdf: 'PDF', doc: 'DOC', result: 'PDF' };
const MIME = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif',
  pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac',
  opus: 'audio/ogg', txt: 'text/plain', html: 'text/html', md: 'text/markdown', zip: 'application/zip',
};
const NATIVE_IMG = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'ico'];

const canEncode = (type) => {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c.toDataURL(type).startsWith(`data:${type}`);
};
const AVIF_OK = canEncode('image/avif');
const WEBP_OK = canEncode('image/webp');

function kindOf(ext) {
  for (const [k, v] of Object.entries(KINDS)) if (v.in.includes(ext)) return k;
  return null;
}
function outputsFor(item) {
  if (item.kind === 'result') return [];
  let outs = [...KINDS[item.kind].out];
  if (!AVIF_OK) outs = outs.filter((f) => f !== 'avif');
  if (!WEBP_OK) outs = outs.filter((f) => f !== 'webp');
  if (item.kind === 'image' && item.ext === 'gif') outs.push('mp4', 'webm');
  return outs;
}
function defaultTarget(item) {
  const e = item.ext;
  switch (item.kind) {
    case 'image': return ['jpg', 'jpeg'].includes(e) ? 'png' : 'jpg';
    case 'video': return e === 'mp4' ? 'mp3' : 'mp4';
    case 'audio': return e === 'mp3' ? 'm4a' : 'mp3';
    case 'pdf': return 'png';
    case 'doc': return 'html';
  }
}

// ---------- Instellingen (onthouden per browser) ----------
const OPT_IDS = ['imgQ', 'imgMax', 'vidRes', 'vidQ', 'audBr', 'pdfDpi'];
const $ = (s) => document.querySelector(s);
function loadOpts() {
  try {
    const saved = JSON.parse(localStorage.getItem('converter-opts') || '{}');
    for (const id of OPT_IDS) if (saved[id] != null) $('#' + id).value = saved[id];
    if (saved.open) $('#settings').open = true;
  } catch {}
  $('#imgQOut').textContent = $('#imgQ').value;
}
function saveOpts() {
  try {
    const o = Object.fromEntries(OPT_IDS.map((id) => [id, $('#' + id).value]));
    o.open = $('#settings').open;
    localStorage.setItem('converter-opts', JSON.stringify(o));
  } catch {}
}
function opts() {
  return {
    imgQ: Number($('#imgQ').value) / 100,
    imgMax: Number($('#imgMax').value),
    vidRes: Number($('#vidRes').value),
    vidQ: $('#vidQ').value,
    audBr: Number($('#audBr').value),
    pdfDpi: Number($('#pdfDpi').value),
  };
}

// ---------- Hulpjes ----------
const scripts = {};
function loadScript(src, globalName) {
  scripts[src] ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res(window[globalName]);
    s.onerror = () => rej(new Error(`Kon ${src} niet laden`));
    document.head.append(s);
  });
  return scripts[src];
}
let pdfjsP;
function pdfjs() {
  pdfjsP ??= import('./vendor/pdfjs/pdf.min.mjs').then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
    return m;
  });
  return pdfjsP;
}
const pdfLib = () => import('./vendor/pdf-lib.esm.min.js');
const JSZip = () => loadScript('vendor/jszip.min.js', 'JSZip');

function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
const baseName = (name) => name.replace(/\.[^.]+$/, '');
const extOf = (name) => (name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
class Cancelled extends Error { constructor() { super('Gestopt'); } }

// ---------- ffmpeg.wasm (video/audio) ----------
let ffP = null;
let ffBusy = false;
const ffTail = [];
function getFFmpeg() {
  if (!ffP) {
    ffP = (async () => {
      showEngine('Video/audio-engine laden (± 31 MB, eenmalig)…');
      const ff = new FFmpeg();
      ff.on('log', ({ message }) => {
        ffTail.push(message);
        if (ffTail.length > 40) ffTail.shift();
      });
      await ff.load({
        coreURL: new URL('./vendor/ffmpeg-core/ffmpeg-core.js', location.href).href,
        wasmURL: new URL('./vendor/ffmpeg-core/ffmpeg-core.wasm', location.href).href,
      });
      showEngine('');
      return ff;
    })();
    ffP.catch(() => { ffP = null; showEngine(''); });
  }
  return ffP;
}
function killFFmpeg() {
  if (ffP && ffBusy) {
    ffP.then((ff) => ff.terminate()).catch(() => {});
    ffP = null;
  }
}

async function runFFmpeg(item, input, inExt, args, outExt, { progress = true } = {}) {
  const ff = await getFFmpeg();
  const inName = `in_${item.id}.${inExt}`;
  const outName = `out_${item.id}.${outExt}`;
  let duration = 0;
  const onLog = ({ message }) => {
    if (!progress) return;
    const d = message.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (d && !duration) duration = +d[1] * 3600 + +d[2] * 60 + +d[3];
    const t = message.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (t && duration) setProgress(item, (+t[1] * 3600 + +t[2] * 60 + +t[3]) / duration);
  };
  ffTail.length = 0;
  ff.on('log', onLog);
  ffBusy = true;
  try {
    await ff.writeFile(inName, new Uint8Array(await input.arrayBuffer()));
    const code = await ff.exec(['-hide_banner', '-i', inName, ...args, '-y', outName]);
    if (cancelRequested) throw new Cancelled();
    if (code !== 0) {
      const why = ffTail.filter((l) => /error|invalid|unknown|not|unsupported/i.test(l)).slice(-2).join(' · ');
      throw new Error(why || `ffmpeg stopte met code ${code}`);
    }
    const data = await ff.readFile(outName);
    return new Blob([data], { type: MIME[outExt] || 'application/octet-stream' });
  } catch (e) {
    if (cancelRequested) throw new Cancelled();
    throw e;
  } finally {
    ffBusy = false;
    ff.off('log', onLog);
    await ff.deleteFile(inName).catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
  }
}

function avArgs(target, o) {
  const crf = { high: 20, normal: 23, small: 28 }[o.vidQ];
  const ab = `${o.audBr}k`;
  // libx264 eist even afmetingen
  const scale = o.vidRes
    ? `scale=-2:'min(${o.vidRes},ih)'`
    : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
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
  throw new Error(`Onbekend doel ${target}`);
}

// ---------- Afbeeldingen ----------
function loadImg(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Browser kan dit beeld niet lezen')); };
    img.src = url;
  });
}
async function decodeImage(item) {
  const { file, ext } = item;
  if (NATIVE_IMG.includes(ext)) {
    try { return await loadImg(file); } catch { /* val terug op ffmpeg */ }
  }
  if (ext === 'heic' || ext === 'heif') {
    try { return await loadImg(file); } catch { /* Safari kan het native, anders: */ }
    const heic2any = await loadScript('vendor/heic2any.min.js', 'heic2any');
    let png = await heic2any({ blob: file, toType: 'image/png' });
    if (Array.isArray(png)) png = png[0];
    return loadImg(png);
  }
  const png = await runFFmpeg(item, file, ext, ['-frames:v', '1'], 'png', { progress: false });
  return loadImg(png);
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
  const ctx = c.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(img, 0, 0, w, h);
  return c;
}
const toBlob = (canvas, type, q) => new Promise((res, rej) =>
  canvas.toBlob((b) => (b ? res(b) : rej(new Error('Coderen mislukt'))), type, q));

const OPAQUE_SRC = ['jpg', 'jpeg', 'heic', 'heif'];
async function imageToPdfPage(pdf, item, o) {
  const img = await decodeImage(item);
  const jpgOk = OPAQUE_SRC.includes(item.ext);
  const canvas = drawImage(img, o.imgMax, jpgOk ? '#fff' : null);
  const bytes = new Uint8Array(await (await toBlob(canvas, jpgOk ? 'image/jpeg' : 'image/png', 0.92)).arrayBuffer());
  const embedded = jpgOk ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
  // 1 px = 0,75 pt (96 dpi); PDF-pagina's mogen max. 14400 pt zijn
  const s = Math.min(0.75, 14400 / Math.max(canvas.width, canvas.height));
  const page = pdf.addPage([canvas.width * s, canvas.height * s]);
  page.drawImage(embedded, { x: 0, y: 0, width: canvas.width * s, height: canvas.height * s });
}

// ---------- Converters ----------
async function convert(item) {
  const o = opts();
  const t = item.target;
  const base = baseName(item.name);
  const outName = (ext) => (ext === item.ext ? `${base}-geconverteerd.${ext}` : `${base}.${ext}`);

  if (item.kind === 'video' || item.kind === 'audio' || (item.kind === 'image' && ['mp4', 'webm'].includes(t))) {
    const blob = await runFFmpeg(item, item.file, item.ext, avArgs(t, o), t);
    return { blob, name: outName(t) };
  }

  if (item.kind === 'image') {
    if (t === 'pdf') {
      const { PDFDocument } = await pdfLib();
      const pdf = await PDFDocument.create();
      await imageToPdfPage(pdf, item, o);
      return { blob: new Blob([await pdf.save()], { type: MIME.pdf }), name: outName('pdf') };
    }
    const img = await decodeImage(item);
    setProgress(item, 0.6);
    const canvas = drawImage(img, o.imgMax, t === 'jpg' ? '#fff' : null);
    const blob = await toBlob(canvas, MIME[t], o.imgQ);
    if (blob.type !== MIME[t]) throw new Error(`Deze browser kan geen ${t.toUpperCase()} maken`);
    return { blob, name: outName(t) };
  }

  if (item.kind === 'pdf') {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await item.file.arrayBuffer()) }).promise;
    if (t === 'txt') {
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        checkCancel();
        const tc = await (await doc.getPage(i)).getTextContent();
        let line = '';
        for (const it of tc.items) line += it.str + (it.hasEOL ? '\n' : '');
        pages.push(line.trim());
        setProgress(item, i / doc.numPages);
      }
      return { blob: new Blob([pages.join('\n\n')], { type: MIME.txt }), name: outName('txt') };
    }
    const files = [];
    const digits = String(doc.numPages).length;
    for (let i = 1; i <= doc.numPages; i++) {
      checkCancel();
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: o.pdfDpi / 72 });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      files.push({ name: `${base}-${String(i).padStart(digits, '0')}.${t}`, blob: await toBlob(c, MIME[t], o.imgQ) });
      setProgress(item, i / doc.numPages);
    }
    if (files.length === 1) return { blob: files[0].blob, name: `${base}.${t}` };
    return { blob: await zipFiles(files), name: `${base}-${t}.zip` };
  }

  if (item.kind === 'doc') {
    const mammoth = await loadScript('vendor/mammoth.browser.min.js', 'mammoth');
    const arrayBuffer = await item.file.arrayBuffer();
    if (t === 'txt') {
      const r = await mammoth.extractRawText({ arrayBuffer });
      return { blob: new Blob([r.value], { type: MIME.txt }), name: outName('txt') };
    }
    if (t === 'md') {
      const r = await mammoth.convertToMarkdown({ arrayBuffer });
      return { blob: new Blob([r.value], { type: MIME.md }), name: outName('md') };
    }
    const r = await mammoth.convertToHtml({ arrayBuffer });
    const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>${esc(base)}</title>
<style>body{max-width:760px;margin:40px auto;padding:0 16px;font:16px/1.55 Georgia,serif;color:#222}
img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>
</head><body>${r.value}</body></html>`;
    return { blob: new Blob([html], { type: MIME.html }), name: outName('html') };
  }
  throw new Error('Niet ondersteund');
}

async function zipFiles(files) {
  const Zip = await JSZip();
  const zip = new Zip();
  const used = new Set();
  for (const f of files) {
    let n = f.name;
    for (let i = 2; used.has(n); i++) n = f.name.replace(/(\.[^.]+)?$/, ` (${i})$1`);
    used.add(n);
    zip.file(n, f.blob);
  }
  return zip.generateAsync({ type: 'blob', mimeType: MIME.zip });
}

// ---------- Lijst / UI ----------
let items = [];
let nextId = 1;
let running = false;
let cancelRequested = false;
const checkCancel = () => { if (cancelRequested) throw new Cancelled(); };

function addFiles(fileList) {
  for (const file of fileList) {
    const ext = extOf(file.name) || (file.type.split('/')[1] || '').replace('jpeg', 'jpg');
    const kind = kindOf(ext);
    const item = { id: nextId++, file, name: file.name || `plakken.${ext}`, ext, kind, status: kind ? 'ready' : 'unsupported' };
    if (kind) item.target = defaultTarget(item);
    items.push(item);
    $('#list').append(renderItem(item));
  }
  refresh();
}

function renderItem(item) {
  const li = document.createElement('li');
  li.className = 'item';
  li.dataset.id = item.id;
  const kindClass = `k-${item.kind || 'none'}`;
  const thumb = item.kind === 'image' && NATIVE_IMG.includes(item.ext)
    ? `<img alt="" src="${URL.createObjectURL(item.file)}">`
    : (KIND_LABEL[item.kind] || item.ext.toUpperCase().slice(0, 4) || '?');
  const outs = item.kind ? outputsFor(item) : [];
  li.innerHTML = `
    <div class="thumb ${kindClass}">${thumb}</div>
    <div class="meta">
      <div class="name" title="${esc(item.name)}">${esc(item.name)}</div>
      <div class="info"></div>
      <div class="progress" hidden><i></i></div>
    </div>
    <label class="target">${outs.length ? `→ <select aria-label="Doelformaat">${outs.map((f) =>
      `<option value="${f}"${f === item.target ? ' selected' : ''}>${f.toUpperCase()}</option>`).join('')}</select>` : ''}</label>
    <div class="row-actions">
      <button class="dl" hidden title="Download">Download</button>
      <button class="icon-btn rm" title="Verwijder" aria-label="Verwijder">✕</button>
    </div>`;
  li.querySelector('select')?.addEventListener('change', (e) => {
    item.target = e.target.value;
    if (item.status === 'done' || item.status === 'error') { item.status = 'ready'; item.result = null; }
    updateItem(item);
    refresh();
  });
  li.querySelector('.dl').addEventListener('click', () => download(item.result));
  li.querySelector('.rm').addEventListener('click', () => {
    if (item.status === 'busy') return;
    items = items.filter((i) => i !== item);
    li.remove();
    refresh();
  });
  item.el = li;
  updateItem(item);
  return li;
}

function updateItem(item) {
  const li = item.el;
  if (!li) return;
  const info = li.querySelector('.info');
  const size = fmtSize(item.file?.size ?? item.result?.blob.size ?? 0);
  const states = {
    ready: `<span>${size}</span>`,
    unsupported: `<span>${size}</span><span class="err">Formaat .${esc(item.ext || '?')} niet ondersteund</span>`,
    busy: `<span>${size}</span><span>Bezig…</span>`,
    done: `<span>${size}</span><span class="ok">✓ ${esc(item.result?.name || '')} · ${fmtSize(item.result?.blob.size || 0)}</span>`,
    error: `<span>${size}</span><span class="err" title="${esc(item.error || '')}">${esc(item.error || 'Mislukt')}</span>`,
  };
  info.innerHTML = states[item.status];
  li.querySelector('.progress').hidden = item.status !== 'busy';
  li.querySelector('.dl').hidden = item.status !== 'done';
  const sel = li.querySelector('select');
  if (sel) sel.disabled = item.status === 'busy' || running;
  li.querySelector('.rm').disabled = item.status === 'busy';
}

function setProgress(item, p) {
  const bar = item.el?.querySelector('.progress');
  if (!bar) return;
  bar.classList.toggle('indet', p == null);
  bar.firstElementChild.style.width = p == null ? '' : `${Math.max(2, Math.min(100, p * 100))}%`;
}

function refresh() {
  const convertible = items.filter((i) => i.kind && i.kind !== 'result');
  $('#queue').hidden = items.length === 0;

  // "Alles naar": formaten die voor minstens één bestand kunnen
  const all = [...new Set(convertible.flatMap(outputsFor))];
  const sel = $('#allTarget');
  const prev = sel.value;
  sel.innerHTML = `<option value="">— per bestand —</option>` +
    all.map((f) => `<option value="${f}">${f.toUpperCase()}</option>`).join('');
  sel.value = all.includes(prev) ? prev : '';
  sel.disabled = running;

  const todo = convertible.filter((i) => i.status === 'ready' || i.status === 'error').length;
  const done = items.filter((i) => i.status === 'done');
  $('#convert').disabled = running || todo === 0;
  $('#convert').textContent = todo > 1 ? `Converteer ${todo} bestanden` : 'Converteer';
  $('#stop').hidden = !running;
  $('#zip').disabled = running || done.length < 2;
  $('#clear').disabled = running;
  const pdfable = convertible.filter((i) => i.kind === 'image' || i.kind === 'pdf');
  $('#combine').hidden = pdfable.length < 2;
  $('#combine').disabled = running;

  const total = items.reduce((s, i) => s + (i.file?.size || 0), 0);
  $('#summary').textContent = `${items.length} bestand${items.length === 1 ? '' : 'en'} · ${fmtSize(total)}` +
    (done.length ? ` · ${done.length} klaar` : '');
}

function showEngine(msg) {
  $('#engine').hidden = !msg;
  $('#engine').textContent = msg;
}

function download({ blob, name }) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

async function runQueue() {
  if (running) return;
  running = true;
  cancelRequested = false;
  const queue = items.filter((i) => i.kind && i.kind !== 'result' && (i.status === 'ready' || i.status === 'error'));
  for (const i of queue) updateItem(i);
  refresh();
  for (const item of queue) {
    if (cancelRequested) break;
    if (!items.includes(item)) continue;
    item.status = 'busy';
    updateItem(item);
    setProgress(item, null);
    try {
      item.result = await convert(item);
      item.status = 'done';
    } catch (e) {
      console.error(e);
      item.status = cancelRequested ? 'ready' : 'error';
      item.error = e.message || String(e);
    }
    updateItem(item);
    refresh();
  }
  running = false;
  for (const i of items) updateItem(i);
  refresh();
  // Eén bestand? Meteen downloaden.
  if (queue.length === 1 && queue[0].status === 'done') download(queue[0].result);
}

async function combinePdf() {
  if (running) return;
  const sources = items.filter((i) => i.kind === 'image' || i.kind === 'pdf');
  running = true;
  cancelRequested = false;
  refresh();
  const result = { id: nextId++, kind: 'result', name: 'gecombineerd.pdf', ext: 'pdf', status: 'busy' };
  items.push(result);
  $('#list').append(renderItem(result));
  setProgress(result, 0);
  try {
    const { PDFDocument } = await pdfLib();
    const pdf = await PDFDocument.create();
    const o = opts();
    for (const [n, src] of sources.entries()) {
      checkCancel();
      if (src.kind === 'pdf') {
        const other = await PDFDocument.load(await src.file.arrayBuffer(), { ignoreEncryption: true });
        for (const p of await pdf.copyPages(other, other.getPageIndices())) pdf.addPage(p);
      } else {
        await imageToPdfPage(pdf, src, o);
      }
      setProgress(result, (n + 1) / sources.length);
    }
    result.result = { blob: new Blob([await pdf.save()], { type: MIME.pdf }), name: 'gecombineerd.pdf' };
    result.status = 'done';
  } catch (e) {
    console.error(e);
    result.status = 'error';
    result.error = e.message || String(e);
  }
  running = false;
  for (const i of items) updateItem(i);
  refresh();
  if (result.status === 'done') download(result.result);
}

// ---------- Events ----------
const drop = $('#drop');
const picker = $('#picker');
picker.addEventListener('change', () => { addFiles(picker.files); picker.value = ''; });
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picker.click(); } });
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => {
  e.preventDefault();
  drop.classList.add('over');
}));
['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => {
  e.preventDefault();
  if (ev === 'dragleave' && e.relatedTarget) return;
  drop.classList.remove('over');
}));
document.addEventListener('drop', (e) => { if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files); });
document.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) addFiles(files);
});

$('#allTarget').addEventListener('change', (e) => {
  const f = e.target.value;
  if (!f) return;
  for (const item of items) {
    if (!item.kind || item.kind === 'result' || item.status === 'busy' || !outputsFor(item).includes(f)) continue;
    item.target = f;
    if (item.status === 'done' || item.status === 'error') { item.status = 'ready'; item.result = null; }
    const sel = item.el.querySelector('select');
    if (sel) sel.value = f;
    updateItem(item);
  }
  refresh();
});
$('#convert').addEventListener('click', runQueue);
$('#combine').addEventListener('click', combinePdf);
$('#stop').addEventListener('click', () => { cancelRequested = true; killFFmpeg(); });
$('#zip').addEventListener('click', async () => {
  const done = items.filter((i) => i.status === 'done').map((i) => i.result);
  download({ blob: await zipFiles(done), name: 'geconverteerd.zip' });
});
$('#clear').addEventListener('click', () => {
  if (running) return;
  items = [];
  $('#list').innerHTML = '';
  refresh();
});
for (const id of OPT_IDS) $('#' + id).addEventListener('input', () => {
  $('#imgQOut').textContent = $('#imgQ').value;
  saveOpts();
});
$('#settings').addEventListener('toggle', saveOpts);

loadOpts();
refresh();

// Debug-/testhaakje
window.__converter = { addFiles, items: () => items, runQueue, combinePdf };
