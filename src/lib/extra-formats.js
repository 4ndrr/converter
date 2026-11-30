// Readers for less common formats: RAW photos, Photoshop, ODT, RTF, EPUB and subtitles.
// All of them run in the browser; heavier libraries are loaded only when needed.

const loadZip = () => import('jszip').then((m) => m.default);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- RAW photos ----------
// Almost every camera RAW file (CR2, CR3, NEF, ARW, DNG, ORF, RW2, RAF, …) contains a full-size or
// large JPEG preview made by the camera. We find the largest baseline/progressive JPEG in the file.
// (The RAW sensor data itself is often a *lossless* JPEG, which browsers can't decode — those are skipped.)

/** Returns the end offset of a JPEG starting at `s`, and its SOF type, or null if it isn't a valid JPEG. */
function scanJpeg(b, s) {
  let p = s + 2;
  let sof = 0;
  while (p + 1 < b.length) {
    if (b[p] !== 0xff) return null;
    const m = b[p + 1];
    if (m === 0xd9) return { end: p + 2, sof }; // end marker — may be the very last bytes of the file
    if (m === 0xff) { p++; continue; }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { p += 2; continue; }
    if (p + 4 > b.length) return null;
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) sof = m;
    p += 2 + len;
    if (m === 0xda) { // start of scan: skip entropy-coded data up to the next real marker
      while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] !== 0x00 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7))) p++;
    }
  }
  return null;
}

/** Orientation (1–8) from a TIFF structure at `base` (TIFF-based RAW files and JPEG EXIF). */
function tiffOrientation(b, base) {
  if (base + 8 > b.length) return 1;
  const le = b[base] === 0x49; // "II" little endian, "MM" big endian
  const u16 = (o) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const u32 = (o) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 2 ** 24
    : b[o] * 2 ** 24 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]));
  const ifd = base + u32(base + 4);
  if (ifd + 2 > b.length) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count && ifd + 2 + i * 12 + 12 <= b.length; i++) {
    const e = ifd + 2 + i * 12;
    if (u16(e) === 0x0112) return u16(e + 8) || 1;
  }
  return 1;
}

/** EXIF orientation inside a JPEG (APP1 "Exif"), or 0 when the JPEG has none. */
function jpegExifOrientation(b) {
  let p = 2;
  while (p + 4 < b.length && b[p] === 0xff) {
    const m = b[p + 1];
    const len = (b[p + 2] << 8) | b[p + 3];
    if (m === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      return tiffOrientation(b, p + 10);
    }
    if (m === 0xda) break;
    p += 2 + len;
  }
  return 0;
}

/**
 * Extracts the largest embedded JPEG preview of a RAW photo.
 * @returns {Promise<{ jpeg: Blob, orientation: number }>} orientation still to apply (1 = none)
 */
export async function extractRawPreview(file) {
  const b = new Uint8Array(await file.arrayBuffer());
  let best = null;
  for (let i = 0; i < b.length - 3; i++) {
    if (b[i] !== 0xff || b[i + 1] !== 0xd8 || b[i + 2] !== 0xff) continue;
    const r = scanJpeg(b, i);
    if (!r) continue;
    if (r.sof >= 0xc0 && r.sof <= 0xc2 && (!best || r.end - i > best.end - best.start)) best = { start: i, end: r.end };
    i = r.end - 1;
  }
  if (!best || best.end - best.start < 2048) return null;
  const jpeg = b.subarray(best.start, best.end);
  // If the preview carries its own EXIF orientation the browser applies it; otherwise use the RAW's.
  const tiffBased = (b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d);
  const orientation = jpegExifOrientation(jpeg) ? 1 : (tiffBased ? tiffOrientation(b, 0) : 1);
  return { jpeg: new Blob([jpeg], { type: 'image/jpeg' }), orientation };
}

/** Draws an image with an EXIF orientation (1–8) applied. */
export function orientCanvas(img, orientation) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const swap = orientation >= 5;
  const c = document.createElement('canvas');
  c.width = swap ? h : w;
  c.height = swap ? w : h;
  const g = c.getContext('2d');
  const m = {
    2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w],
  }[orientation];
  if (m) g.setTransform(...m);
  g.drawImage(img, 0, 0);
  return c;
}

// ---------- Photoshop ----------
/** Returns the merged (composite) image of a PSD/PSB as a canvas, or null when the file has none. */
export async function decodePsd(file) {
  const { readPsd } = await import('ag-psd');
  const psd = readPsd(await file.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: true });
  return psd.canvas ?? null;
}

// ---------- Documents → HTML ----------
/** Plain text from HTML, with paragraphs separated by blank lines. */
export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const BLOCK = /^(P|DIV|H[1-6]|LI|TR|BLOCKQUOTE|PRE|SECTION|ARTICLE|TABLE|UL|OL)$/;
  let out = '';
  const walk = (n) => {
    if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, ' '); return; }
    if (n.nodeType !== 1) return;
    if (n.tagName === 'BR') { out += '\n'; return; }
    if (n.tagName === 'TD' || n.tagName === 'TH') out += '\t';
    if (n.tagName === 'LI') out += '• ';
    for (const c of n.childNodes) walk(c);
    if (BLOCK.test(n.tagName)) out += '\n\n';
  };
  walk(doc.body);
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp' };
async function zipDataUri(zip, path) {
  const f = zip.file(decodeURIComponent(path));
  if (!f) return null;
  const ext = (path.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  return `data:${IMG_MIME[ext] || 'application/octet-stream'};base64,${await f.async('base64')}`;
}
const resolvePath = (base, rel) => {
  const parts = base.split('/').slice(0, -1);
  for (const seg of rel.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
};

/** OpenDocument Text (.odt) → HTML body. */
export async function odtToHtml(file) {
  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const xml = await zip.file('content.xml')?.async('string');
  if (!xml) throw new Error('content.xml missing');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const attr = (el, name) => el.getAttribute(name) ?? '';

  // Bold / italic / underline come from automatic styles.
  const styles = new Map();
  for (const s of doc.getElementsByTagName('style:style')) {
    const tp = s.getElementsByTagName('style:text-properties')[0];
    if (!tp) continue;
    styles.set(attr(s, 'style:name'), {
      b: /bold|[6-9]00/.test(attr(tp, 'fo:font-weight')),
      i: attr(tp, 'fo:font-style') === 'italic',
      u: !!attr(tp, 'style:text-underline-style') && attr(tp, 'style:text-underline-style') !== 'none',
    });
  }
  const wrap = (html, styleName) => {
    const st = styles.get(styleName);
    if (!st) return html;
    if (st.b) html = `<b>${html}</b>`;
    if (st.i) html = `<i>${html}</i>`;
    if (st.u) html = `<u>${html}</u>`;
    return html;
  };

  const render = async (node) => {
    let html = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { html += esc(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const inner = () => render(n);
      switch (n.nodeName) {
        case 'text:h': { const lvl = Math.min(6, Number(attr(n, 'text:outline-level')) || 1); html += `<h${lvl}>${await inner()}</h${lvl}>`; break; }
        case 'text:p': html += `<p>${wrap((await inner()) || '&nbsp;', attr(n, 'text:style-name'))}</p>`; break;
        case 'text:span': html += wrap(await inner(), attr(n, 'text:style-name')); break;
        case 'text:a': html += `<a href="${esc(attr(n, 'xlink:href'))}">${await inner()}</a>`; break;
        case 'text:s': html += '&nbsp;'.repeat(Number(attr(n, 'text:c')) || 1); break;
        case 'text:tab': html += '&emsp;'; break;
        case 'text:line-break': html += '<br>'; break;
        case 'text:list': html += `<ul>${await inner()}</ul>`; break;
        case 'text:list-item': html += `<li>${await inner()}</li>`; break;
        case 'table:table': html += `<table>${await inner()}</table>`; break;
        case 'table:table-row': html += `<tr>${await inner()}</tr>`; break;
        case 'table:table-cell': html += `<td>${await inner()}</td>`; break;
        case 'draw:image': {
          const src = await zipDataUri(zip, attr(n, 'xlink:href'));
          if (src) html += `<img src="${src}" alt="">`;
          break;
        }
        case 'text:note': case 'office:annotation': case 'text:sequence-decls': case 'text:tracked-changes': break;
        default: html += await inner();
      }
    }
    return html;
  };
  const body = doc.getElementsByTagName('office:text')[0];
  if (!body) throw new Error('No text body');
  return render(body);
}

/** Rich Text Format → HTML body (text, paragraphs, bold/italic/underline, special characters). */
export function rtfToHtml(rtf) {
  const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr',
    'footerl', 'footerr', 'footnote', 'generator', 'listtable', 'listoverridetable', 'rsidtbl', 'xmlnstbl',
    'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'object', 'fldinst', 'filetbl', 'revtbl',
    'operator', 'author', 'title', 'company', 'pgdsctbl', 'mmathPr', 'wgrffmtfilter', 'bkmkstart', 'bkmkend']);
  let codepage = 'windows-1252';
  const decodeByte = (byte) => {
    try { return new TextDecoder(codepage).decode(new Uint8Array([byte])); } catch { return String.fromCharCode(byte); }
  };
  const paragraphs = [];
  let runs = [];
  let state = { skip: false, b: false, i: false, u: false, uc: 1 };
  const stack = [];
  let pendingSkip = 0; // characters to skip after \uN
  const push = (text) => {
    if (state.skip || !text) return;
    if (pendingSkip > 0) { const n = Math.min(pendingSkip, text.length); pendingSkip -= n; text = text.slice(n); if (!text) return; }
    const last = runs[runs.length - 1];
    if (last && last.b === state.b && last.i === state.i && last.u === state.u) last.text += text;
    else runs.push({ text, b: state.b, i: state.i, u: state.u });
  };
  const newPara = () => { paragraphs.push(runs); runs = []; };

  for (let p = 0; p < rtf.length; p++) {
    const ch = rtf[p];
    if (ch === '{') { stack.push(state); state = { ...state }; continue; }
    if (ch === '}') { state = stack.pop() ?? state; continue; }
    if (ch === '\r' || ch === '\n') continue;
    if (ch !== '\\') { push(ch); continue; }
    const next = rtf[p + 1];
    if (next === '\\' || next === '{' || next === '}') { push(next); p++; continue; }
    if (next === "'") { push(decodeByte(parseInt(rtf.substr(p + 2, 2), 16))); p += 3; continue; }
    if (next === '*') { state.skip = true; p++; continue; }
    if (next === '~') { push(' '); p++; continue; }
    if (next === '-') { p++; continue; }
    if (next === '_') { push('-'); p++; continue; }
    if (next === '\n' || next === '\r') { if (!state.skip) newPara(); p++; continue; }
    const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(p + 1, p + 40));
    if (!m) { p++; continue; }
    p += m[0].length;
    const word = m[1];
    const num = m[2] === undefined ? null : Number(m[2]);
    if (SKIP.has(word)) { state.skip = true; continue; }
    switch (word) {
      case 'ansicpg': codepage = `windows-${num}`; break;
      case 'par': case 'sect': if (!state.skip) newPara(); break;
      case 'line': push('\n'); break;
      case 'tab': push('\t'); break;
      case 'cell': push('\t'); break;
      case 'row': if (!state.skip) newPara(); break;
      case 'b': state.b = num !== 0; break;
      case 'i': state.i = num !== 0; break;
      case 'ul': state.u = num !== 0; break;
      case 'ulnone': state.u = false; break;
      case 'plain': state.b = state.i = state.u = false; break;
      case 'uc': state.uc = num ?? 1; break;
      case 'u': push(String.fromCharCode(num < 0 ? num + 65536 : num)); pendingSkip = state.uc; break;
      case 'emdash': push('—'); break;
      case 'endash': push('–'); break;
      case 'bullet': push('•'); break;
      case 'lquote': push('‘'); break;
      case 'rquote': push('’'); break;
      case 'ldblquote': push('“'); break;
      case 'rdblquote': push('”'); break;
      default: break;
    }
  }
  if (runs.length) newPara();
  const runHtml = (r) => {
    let h = esc(r.text).replace(/\n/g, '<br>').replace(/\t/g, '&emsp;');
    if (r.b) h = `<b>${h}</b>`;
    if (r.i) h = `<i>${h}</i>`;
    if (r.u) h = `<u>${h}</u>`;
    return h;
  };
  // Drop empty paragraphs at the start/end, keep blank ones in between as spacing.
  while (paragraphs.length && !paragraphs[0].some((r) => r.text.trim())) paragraphs.shift();
  while (paragraphs.length && !paragraphs[paragraphs.length - 1].some((r) => r.text.trim())) paragraphs.pop();
  return paragraphs.map((rs) => `<p>${rs.map(runHtml).join('') || '&nbsp;'}</p>`).join('\n');
}

/** EPUB e-book → one HTML body (chapters in reading order, images embedded) and its title. */
export async function epubToHtml(file) {
  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const container = parseXml(await zip.file('META-INF/container.xml').async('string'));
  const opfPath = container.getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new Error('No OPF');
  const opf = parseXml(await zip.file(opfPath).async('string'));
  const title = opf.getElementsByTagName('dc:title')[0]?.textContent?.trim() || '';
  const manifest = new Map([...opf.getElementsByTagName('item')].map((i) => [i.getAttribute('id'), i.getAttribute('href')]));
  const spine = [...opf.getElementsByTagName('itemref')].map((r) => manifest.get(r.getAttribute('idref'))).filter(Boolean);

  const chapters = [];
  for (const href of spine) {
    const path = resolvePath(opfPath, href.split('#')[0]);
    const src = await zip.file(decodeURIComponent(path))?.async('string');
    if (!src) continue;
    let doc = new DOMParser().parseFromString(src, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(src, 'text/html');
    const body = doc.getElementsByTagName('body')[0];
    if (!body) continue;
    for (const el of [...body.querySelectorAll('script, link, style')]) el.remove();
    for (const img of body.querySelectorAll('img')) {
      const s = img.getAttribute('src');
      if (s && !/^(data|https?):/.test(s)) img.setAttribute('src', (await zipDataUri(zip, resolvePath(path, s))) ?? '');
    }
    for (const img of body.querySelectorAll('image')) { // images inside SVG
      const s = img.getAttribute('xlink:href') || img.getAttribute('href');
      if (s && !/^(data|https?):/.test(s)) img.setAttribute('href', (await zipDataUri(zip, resolvePath(path, s))) ?? '');
    }
    chapters.push(`<section class="chapter">${body.innerHTML}</section>`);
  }
  if (!chapters.length) throw new Error('No chapters');
  return { body: chapters.join('\n'), title };
}

// ---------- Subtitles ----------
const pad = (n, w = 2) => String(n).padStart(w, '0');
/** "01:02.5", "1:02:03.456", "00:00:01,000" → "HH:MM:SS<sep>mmm" */
function normTime(t, sep) {
  const m = t.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/);
  if (!m) return null;
  return `${pad(m[1] ?? 0)}:${pad(m[2])}:${pad(m[3])}${sep}${m[4].padEnd(3, '0')}`;
}
function parseCues(text) {
  const blocks = text.replace(/\r\n?/g, '\n').replace(/^﻿/, '').split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue; // header, NOTE, STYLE, REGION
    const [a, b] = lines[ti].split('-->');
    cues.push({ start: a.trim(), end: b.trim().split(/\s+/)[0], text: lines.slice(ti + 1) });
  }
  return cues;
}
/** SRT ↔ VTT, or plain text of the subtitles. */
export function convertSubtitles(text, from, to) {
  const cues = parseCues(text);
  if (to === 'txt') return cues.map((c) => c.text.join('\n').replace(/<[^>]+>/g, '')).join('\n\n') + '\n';
  if (to === 'vtt') {
    return 'WEBVTT\n\n' + cues.map((c, i) => `${i + 1}\n${normTime(c.start, '.')} --> ${normTime(c.end, '.')}\n${c.text.join('\n')}`).join('\n\n') + '\n';
  }
  // to SRT: SRT only knows <b>, <i>, <u> and <font>; strip VTT-only tags like <v Name> or <c.class>
  const clean = (l) => l.replace(/<(?!\/?(b|i|u|font)\b)[^>]+>/g, '');
  return cues.map((c, i) => `${i + 1}\n${normTime(c.start, ',')} --> ${normTime(c.end, ',')}\n${c.text.map(clean).join('\n')}`).join('\n\n') + '\n';
}

// ---------- Archives ----------
// libarchive.js (WebAssembly, in a worker) reads ZIP, RAR, 7z, TAR, GZ, BZ2, XZ, CAB, ISO, …
let archiveReady = null;
async function loadArchive() {
  archiveReady ??= import('libarchive.js').then((m) => {
    m.Archive.init({ workerUrl: new URL(`${import.meta.env.BASE_URL}vendor/libarchive/worker-bundle.js`, location.href).href });
    return m.Archive;
  });
  return archiveReady;
}

/**
 * Unpacks an archive. Returns the files with their paths, or `{ single }` for a plain .gz/.bz2/.xz
 * of one file (not a tarball).
 * @returns {Promise<{ files: {name: string, blob: Blob}[] } | { single: {name: string, blob: Blob} }>}
 */
export async function extractArchive(file, base, t) {
  const ext = (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  if (ext === 'gz' && !/\.tar\.gz$/i.test(file.name)) {
    // A .gz can be one compressed file rather than an archive: check for a tar header inside.
    const { gunzipSync } = await import('fflate');
    let data;
    try { data = gunzipSync(new Uint8Array(await file.arrayBuffer())); } catch { throw new Error(t('errArchive')); }
    const isTar = data.length > 262 && new TextDecoder().decode(data.subarray(257, 262)) === 'ustar';
    if (!isTar) return { single: { name: base, blob: new Blob([data]) } };
    file = new File([data], `${base}.tar`);
  }
  const Archive = await loadArchive();
  let archive;
  try { archive = await Archive.open(file); } catch { throw new Error(t('errArchive')); }
  if (await archive.hasEncryptedData()) throw new Error(t('errArchivePassword'));
  await archive.extractFiles();
  const list = await archive.getFilesArray();
  const files = list
    .filter((e) => e.file instanceof Blob)
    .map((e) => ({ name: `${e.path || ''}${e.file.name}`.replace(/^(\.\/)+/, ''), blob: e.file }));
  if (!files.length) throw new Error(t('errArchiveEmpty'));
  return { files };
}

/** Builds a gzip-compressed tar (.tgz) from files with paths. */
export async function makeTarGz(files) {
  const enc = new TextEncoder();
  const chunks = [];
  const octal = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
  const mtime = Math.floor(Date.now() / 1000);
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const header = new Uint8Array(512);
    let name = f.name;
    let prefix = '';
    if (enc.encode(name).length > 100) { // ustar: split long paths into prefix/name at a "/"
      const cut = name.lastIndexOf('/', name.length - 1);
      if (cut > 0) { prefix = name.slice(0, cut); name = name.slice(cut + 1); }
    }
    const put = (str, off, len) => header.set(enc.encode(str).subarray(0, len), off);
    put(name, 0, 100);
    put('0000644\0', 100, 8);
    put('0000000\0', 108, 8);
    put('0000000\0', 116, 8);
    put(octal(data.length, 12), 124, 12);
    put(octal(mtime, 12), 136, 12);
    put('        ', 148, 8); // checksum placeholder (spaces)
    put('0', 156, 1);
    put('ustar\0', 257, 6);
    put('00', 263, 2);
    put(prefix, 345, 155);
    const sum = header.reduce((a, b) => a + b, 0);
    put(octal(sum, 7) + ' ', 148, 8);
    chunks.push(header, data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad) chunks.push(new Uint8Array(pad));
  }
  chunks.push(new Uint8Array(1024)); // two empty blocks end the archive
  const tar = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { tar.set(c, o); o += c.length; }
  const { gzipSync } = await import('fflate');
  return new Blob([gzipSync(tar, { level: 6 })], { type: 'application/gzip' });
}

// ---------- Data formats (JSON, YAML, XML) ----------
const xmlOpts = { ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text' };

/** Parses JSON, YAML or XML text into a JS value. */
export async function parseData(text, ext, t) {
  try {
    if (ext === 'json') return JSON.parse(text.replace(/^﻿/, ''));
    if (ext === 'yaml' || ext === 'yml') return (await import('js-yaml')).load(text);
    if (ext === 'xml') {
      const { XMLParser, XMLValidator } = await import('fast-xml-parser');
      const ok = XMLValidator.validate(text);
      if (ok !== true) throw new Error(ok.err?.msg || 'invalid XML');
      const value = new XMLParser({ ...xmlOpts, parseTagValue: true }).parse(text);
      delete value['?xml'];
      return value;
    }
  } catch (e) {
    throw new Error(`${t('errData', { fmt: ext.toUpperCase() })}: ${e.message}`);
  }
  throw new Error(t('errUnsupported'));
}

/** XML element names may not contain spaces etc. or start with a digit. */
function xmlSafeKeys(value) {
  if (Array.isArray(value)) return value.map(xmlSafeKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => {
    let key = k.startsWith('@_') || k === '#text' ? k : k.replace(/[^\w.-]/g, '_');
    if (/^[^A-Za-z_@#]/.test(key)) key = `_${key}`;
    return [key, xmlSafeKeys(v)];
  }));
}

/** Serialises a JS value as JSON, YAML or XML. */
export async function serializeData(value, fmt) {
  if (fmt === 'json') return JSON.stringify(value, null, 2) + '\n';
  if (fmt === 'yaml') return (await import('js-yaml')).dump(value, { lineWidth: 120, noRefs: true });
  const { XMLBuilder } = await import('fast-xml-parser');
  let root = xmlSafeKeys(value);
  if (Array.isArray(root)) root = { root: { item: root } };
  else if (!root || typeof root !== 'object') root = { root };
  else if (Object.keys(root).length !== 1 || Array.isArray(Object.values(root)[0])) root = { root };
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLBuilder({ ...xmlOpts, format: true, suppressEmptyNode: true }).build(root);
}

// ---------- Fonts (TTF/OTF ↔ WOFF/WOFF2) ----------
const tag4 = (u, o = 0) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);

/** WOFF 1.0 → sfnt (TTF/OTF): inflate each table and rebuild the table directory. */
async function woffToSfnt(u) {
  const { unzlibSync } = await import('fflate');
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const flavor = v.getUint32(4);
  const n = v.getUint16(12);
  const tables = [];
  for (let i = 0; i < n; i++) {
    const e = 44 + i * 20;
    const off = v.getUint32(e + 4);
    const comp = v.getUint32(e + 8);
    const orig = v.getUint32(e + 12);
    const raw = u.subarray(off, off + comp);
    tables.push({ tag: v.getUint32(e), checksum: v.getUint32(e + 16), data: comp < orig ? unzlibSync(raw) : raw });
  }
  return buildSfnt(flavor, tables);
}

function buildSfnt(flavor, tables) {
  const n = tables.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  let size = 12 + 16 * n;
  for (const t of tables) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint32(0, flavor);
  v.setUint16(4, n);
  v.setUint16(6, pow * 16);
  v.setUint16(8, Math.log2(pow));
  v.setUint16(10, n * 16 - pow * 16);
  let off = 12 + 16 * n;
  tables.forEach((t, i) => {
    const e = 12 + i * 16;
    v.setUint32(e, t.tag);
    v.setUint32(e + 4, t.checksum);
    v.setUint32(e + 8, off);
    v.setUint32(e + 12, t.data.length);
    out.set(t.data, off);
    off += (t.data.length + 3) & ~3;
  });
  return out;
}

/** sfnt → WOFF 1.0: zlib-compress each table (kept raw when that isn't smaller). */
async function sfntToWoff(u) {
  const { zlibSync } = await import('fflate');
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const n = v.getUint16(4);
  const entries = [];
  let sfntSize = 12 + 16 * n;
  for (let i = 0; i < n; i++) {
    const e = 12 + i * 16;
    const off = v.getUint32(e + 8);
    const len = v.getUint32(e + 12);
    const raw = u.subarray(off, off + len);
    const comp = zlibSync(raw, { level: 9 });
    entries.push({ tag: v.getUint32(e), checksum: v.getUint32(e + 4), orig: len, data: comp.length < len ? comp : raw });
    sfntSize += (len + 3) & ~3;
  }
  let size = 44 + 20 * n;
  for (const t of entries) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size);
  const w = new DataView(out.buffer);
  out.set([0x77, 0x4f, 0x46, 0x46]); // "wOFF"
  w.setUint32(4, v.getUint32(0));
  w.setUint32(8, size);
  w.setUint16(12, n);
  w.setUint32(16, sfntSize);
  w.setUint16(20, 1);
  let off = 44 + 20 * n;
  entries.forEach((t, i) => {
    const e = 44 + i * 20;
    w.setUint32(e, t.tag);
    w.setUint32(e + 4, off);
    w.setUint32(e + 8, t.data.length);
    w.setUint32(e + 12, t.orig);
    w.setUint32(e + 16, t.checksum);
    out.set(t.data, off);
    off += (t.data.length + 3) & ~3;
  });
  return out;
}

/** WOFF2 (Brotli + glyph transforms) via woff2-encoder (Google's woff2 in WebAssembly). */
const loadWoff2 = () => import('woff2-encoder');

/**
 * Converts between TTF/OTF, WOFF and WOFF2.
 * @returns {Promise<{ data: Uint8Array, ext: string }>} ext is ttf/otf by the font's real outline type
 */
export async function convertFont(file, target, t) {
  const u = new Uint8Array(await file.arrayBuffer());
  const sig = tag4(u);
  let sfnt;
  if (sig === 'wOF2') sfnt = await (await loadWoff2()).decompress(u);
  else if (sig === 'wOFF') sfnt = await woffToSfnt(u);
  else if (sig === 'OTTO' || sig === 'true' || (u[0] === 0 && u[1] === 1 && u[2] === 0 && u[3] === 0)) sfnt = u;
  else throw new Error(t('errFont'));
  const flavorExt = tag4(sfnt) === 'OTTO' ? 'otf' : 'ttf';
  if (target === 'woff2') return { data: await (await loadWoff2()).compress(sfnt), ext: 'woff2' };
  if (target === 'woff') return { data: await sfntToWoff(sfnt), ext: 'woff' };
  return { data: sfnt, ext: flavorExt };
}
