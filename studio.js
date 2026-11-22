// Free Emote Maker: everything runs in the browser, nothing is uploaded.
import { autoKey as keyFromCorners, cutAlpha } from "./key.js";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const M = 512;        // master size
const MAXSRC = 1024;  // source images are scaled down to this before editing
const GIF_FRAMES = 30, GIF_DELAY = 40, GIF_SIZE = 112;

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('on'), 1600);
}

/* ---------- tabs ---------- */
function showTab(id) {
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
  $$('.panel').forEach((p) => { p.hidden = p.id !== id; });
  if (id === 'ideas') fillIdeas();
  if (id === 'trending') fillTrending();
  try { history.replaceState(null, '', '#' + id); } catch {}
}
$$('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
const startTab = location.hash.slice(1);
showTab(['make', 'ideas', 'trending'].includes(startTab) ? startTab : 'make');

/* ---------- state ---------- */
const st = {
  w: 0, h: 0, srcData: null, key: null,
  thr: 36, soft: 18, edges: true, zoom: 1, ox: 0, oy: 0,
  bbox: null, T: null, mode: 'look', brush: 24, undo: [],
};
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ctx2d = (c) => c.getContext('2d', { willReadFrequently: true });
let cut, cutCtx, erase, eraseCtx;
const master = $('#master');
const mctx = ctx2d(master);

/* ---------- load ---------- */
async function load(file) {
  if (!file || !file.type.startsWith('image/')) return toast('That file is not an image');
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); return toast('Could not read that image'); }
  const k = Math.min(1, MAXSRC / Math.max(img.naturalWidth, img.naturalHeight));
  st.w = Math.max(1, Math.round(img.naturalWidth * k));
  st.h = Math.max(1, Math.round(img.naturalHeight * k));
  const src = canvas(st.w, st.h);
  const sctx = ctx2d(src);
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(img, 0, 0, st.w, st.h); // a GIF draws its first frame
  URL.revokeObjectURL(url);
  st.srcData = sctx.getImageData(0, 0, st.w, st.h);
  cut = canvas(st.w, st.h); cutCtx = ctx2d(cut);
  erase = canvas(st.w, st.h); eraseCtx = ctx2d(erase);
  st.undo = [];
  st.key = autoKey();
  st.zoom = 1; st.ox = 0; st.oy = 0;
  syncSliders();
  $('#name').value = (file.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25)) || 'emote';
  $('#work').hidden = false;
  $('#gifbox').hidden = true;
  $$('#presets button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
  rebuild(true);
  $('#work').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Background colour guess: the most common corner colour, or none if the
// corners are already see-through.
function autoKey() { return keyFromCorners(st.srcData.data, st.w, st.h); }

/* ---------- background removal ---------- */
function buildCut() {
  const { w, h } = st, n = w * h, s = st.srcData.data;
  const out = new ImageData(new Uint8ClampedArray(s), w, h);
  const o = out.data;
  cutAlpha(s, o, w, h, st.key, { thr: st.thr, soft: st.soft, edges: st.edges });
  cutCtx.clearRect(0, 0, w, h);
  cutCtx.putImageData(out, 0, 0);
  cutCtx.globalCompositeOperation = 'destination-out';
  cutCtx.drawImage(erase, 0, 0);
  cutCtx.globalCompositeOperation = 'source-over';
}

function bbox() {
  const { w, h } = st, d = cutCtx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 16) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// refit=true re-trims to the art; erasing keeps the current framing so the image doesn't jump
function rebuild(refit) {
  buildCut();
  if (refit || !st.bbox) st.bbox = bbox();
  compose();
}

function compose() {
  const b = st.bbox;
  const s = ((M * 0.94) / Math.max(b.w, b.h)) * st.zoom;
  const cx = M / 2 + (st.ox * M) / 100, cy = M / 2 + (st.oy * M) / 100;
  st.T = { s, x: cx - (b.x + b.w / 2) * s, y: cy - (b.y + b.h / 2) * s };
  mctx.clearRect(0, 0, M, M);
  mctx.imageSmoothingQuality = 'high';
  mctx.drawImage(cut, st.T.x, st.T.y, st.w * s, st.h * s);
  drawPreviews();
  const k = st.key;
  $('#sw').style.background = k ? `rgb(${k[0]},${k[1]},${k[2]})` : 'transparent';
  $('#swtxt').textContent = k ? '' : 'nothing (already see-through)';
}

// Halve step by step for a clean small version.
function scaled(size) {
  let c = master;
  while (c.width / 2 > size) {
    const h = canvas(Math.round(c.width / 2), Math.round(c.width / 2));
    const x = ctx2d(h);
    x.imageSmoothingQuality = 'high';
    x.drawImage(c, 0, 0, h.width, h.height);
    c = h;
  }
  const out = canvas(size, size);
  const x = ctx2d(out);
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, size, size);
  return out;
}

function drawPreviews() {
  const sizes = [112, 56, 28].map((n) => scaled(n));
  for (const id of ['#pvdk', '#pvlt']) {
    const box = $(id);
    box.replaceChildren(...sizes.map((c) => { const k = canvas(c.width, c.height); k.getContext('2d').drawImage(c, 0, 0); return k; }));
  }
  $$('.chatline .cl').forEach((slot) => {
    const k = canvas(28, 28);
    k.getContext('2d').drawImage(sizes[2], 0, 0);
    k.style.verticalAlign = 'middle';
    slot.replaceChildren(k);
  });
}

/* ---------- pointer tools ---------- */
const stage = $('#stage');
function setMode(m) {
  st.mode = st.mode === m ? 'look' : m;
  stage.dataset.mode = st.mode;
  $$('[data-mode]').forEach((b) => { if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.dataset.mode === st.mode)); });
  $('#brushrow').hidden = st.mode !== 'erase';
  $('#hint').textContent = st.mode === 'pick' ? 'Tap the colour you want gone.'
    : st.mode === 'erase' ? 'Drag over anything left behind.'
    : 'Tap Pick background, then tap the colour to remove.';
}
$$('button[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

function toSrc(e) {
  const r = master.getBoundingClientRect();
  const mx = ((e.clientX - r.left) * M) / r.width, my = ((e.clientY - r.top) * M) / r.height;
  return { x: (mx - st.T.x) / st.T.s, y: (my - st.T.y) / st.T.s };
}
function dab(p) {
  const r = st.brush / st.T.s;
  for (const [c, x] of [[erase, eraseCtx], [cut, cutCtx]]) {
    x.globalCompositeOperation = c === cut ? 'destination-out' : 'source-over';
    x.fillStyle = '#000';
    x.beginPath(); x.arc(p.x, p.y, r, 0, Math.PI * 2); x.fill();
    x.globalCompositeOperation = 'source-over';
  }
}
let drawing = false, last = null;
stage.addEventListener('pointerdown', (e) => {
  if (!st.srcData) return;
  const p = toSrc(e);
  if (st.mode === 'pick') {
    const x = Math.floor(p.x), y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= st.w || y >= st.h) return;
    const i = (y * st.w + x) * 4, d = st.srcData.data;
    st.key = [d[i], d[i + 1], d[i + 2]];
    rebuild(true);
    setMode('pick');
    return;
  }
  if (st.mode === 'erase') {
    st.undo.push(eraseCtx.getImageData(0, 0, st.w, st.h));
    if (st.undo.length > 12) st.undo.shift();
    drawing = true; last = p;
    stage.setPointerCapture(e.pointerId);
    dab(p); compose();
  }
});
stage.addEventListener('pointermove', (e) => {
  if (!drawing) return;
  const p = toSrc(e);
  const step = Math.max(1, (st.brush / st.T.s) / 3);
  const dx = p.x - last.x, dy = p.y - last.y, dist = Math.hypot(dx, dy);
  for (let t = step; t <= dist; t += step) dab({ x: last.x + (dx * t) / dist, y: last.y + (dy * t) / dist });
  dab(p); last = p;
  mctx.clearRect(0, 0, M, M);
  mctx.drawImage(cut, st.T.x, st.T.y, st.w * st.T.s, st.h * st.T.s);
});
const endDraw = () => { if (drawing) { drawing = false; compose(); } };
stage.addEventListener('pointerup', endDraw);
stage.addEventListener('pointercancel', endDraw);

$('#undo').addEventListener('click', () => {
  const prev = st.undo.pop();
  if (!prev) return toast('Nothing to undo');
  eraseCtx.putImageData(prev, 0, 0);
  rebuild(false);
});
$('#fit').addEventListener('click', () => { st.zoom = 1; st.ox = 0; st.oy = 0; syncSliders(); rebuild(true); });

/* ---------- sliders ---------- */
const sliders = {
  thr: { set: (v) => { st.thr = v; }, get: () => st.thr, refit: true },
  soft: { set: (v) => { st.soft = v; }, get: () => st.soft, refit: true },
  zoom: { set: (v) => { st.zoom = v / 100; }, get: () => Math.round(st.zoom * 100) },
  ox: { set: (v) => { st.ox = v; }, get: () => st.ox },
  oy: { set: (v) => { st.oy = v; }, get: () => st.oy },
  brush: { set: (v) => { st.brush = v; }, get: () => st.brush, none: true },
};
let pending = 0;
for (const [id, s] of Object.entries(sliders)) {
  $('#' + id).addEventListener('input', (e) => {
    s.set(Number(e.target.value));
    $('#' + id + 'v').textContent = e.target.value;
    if (s.none || !st.srcData) return;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => (s.refit ? rebuild(true) : compose()));
  });
}
function syncSliders() {
  for (const [id, s] of Object.entries(sliders)) { $('#' + id).value = s.get(); $('#' + id + 'v').textContent = s.get(); }
}
$('#edges').addEventListener('change', (e) => { st.edges = e.target.checked; if (st.srcData) rebuild(true); });

/* ---------- file input ---------- */
const drop = $('#drop');
$('#file').addEventListener('change', (e) => load(e.target.files[0]));
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => { e.preventDefault(); load(e.dataTransfer.files[0]); });
window.addEventListener('paste', (e) => {
  const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
  if (f) load(f);
});

/* ---------- downloads ---------- */
const emoteName = () => ($('#name').value.replace(/[^A-Za-z0-9_]/g, '') || 'emote');
function save(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const pngOf = (c) => new Promise((res) => c.toBlob(res, 'image/png'));
async function dl(size) {
  const c = size === M ? master : scaled(size);
  save(await pngOf(c), `${emoteName()}_${size}.png`);
}
$$('[data-dl]').forEach((b) => b.addEventListener('click', () => dl(Number(b.dataset.dl))));
$('#dlall').addEventListener('click', async () => {
  for (const n of [112, 56, 28]) { await dl(n); await new Promise((r) => setTimeout(r, 350)); }
  toast('Saved 3 sizes');
});

/* ---------- make it move ---------- */
const ease = (t) => 1 - Math.pow(1 - t, 3);
const PRESETS = {
  shake: (t) => ({ x: Math.sin(t * Math.PI * 8) * 5, r: Math.sin(t * Math.PI * 8 + 1) * 0.07 }),
  bounce: (t) => {
    const k = Math.abs(Math.sin(t * Math.PI * 2));
    const sq = Math.max(0, 0.25 - k) / 0.25;
    return { y: -k * 12 + sq * 4, sx: 1 + 0.1 * sq, sy: 1 - 0.1 * sq };
  },
  beat: (t) => {
    const b = Math.max(0, Math.sin(t * Math.PI * 4)) * (t < 0.5 ? 1 : 0.6);
    return { sx: 1 + 0.12 * b, sy: 1 + 0.12 * b };
  },
  spin: (t) => ({ r: t * Math.PI * 2, sx: 0.86, sy: 0.86 }),
  roll: (t) => { const x = (t * 2 - 1) * GIF_SIZE; return { x, r: x / (GIF_SIZE / 2), sx: 0.86, sy: 0.86 }; },
  rave: (t) => ({ hue: t * 360 }),
  slidein: (t) => ({ x: t < 0.5 ? -GIF_SIZE * (1 - ease(t * 2)) : 0 }),
  slideout: (t) => ({ x: t < 0.5 ? 0 : GIF_SIZE * ease((t - 0.5) * 2) }),
};
function frame(src, preset, t, x) {
  const f = PRESETS[preset](t), S = GIF_SIZE;
  x.clearRect(0, 0, S, S);
  x.save();
  x.translate(S / 2 + (f.x || 0), S / 2 + (f.y || 0));
  x.rotate(f.r || 0);
  x.scale(f.sx || 1, f.sy || 1);
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, -S / 2, -S / 2, S, S);
  x.restore();
  if (f.hue != null) {
    x.globalCompositeOperation = 'source-atop';
    x.fillStyle = `hsla(${f.hue},100%,55%,.5)`;
    x.fillRect(0, 0, S, S);
    x.globalCompositeOperation = 'source-over';
  }
}
let gifenc = null;
let gifBlob = null, gifPreset = '';
async function makeGif(preset) {
  gifenc ||= await import('https://cdn.jsdelivr.net/npm/gifenc@1.0.3/+esm');
  const { GIFEncoder, quantize, applyPalette } = gifenc;
  const S = GIF_SIZE, c = canvas(S, S), x = ctx2d(c), src = scaled(S * 2);
  const gif = GIFEncoder();
  for (let i = 0; i < GIF_FRAMES; i++) {
    frame(src, preset, i / GIF_FRAMES, x);
    const data = x.getImageData(0, 0, S, S).data;
    // GIF has 1-bit transparency: make every see-through pixel the same colour
    // so they all land on one palette entry
    for (let p = 0; p < data.length; p += 4) {
      if (data[p + 3] < 128) { data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 0; } else data[p + 3] = 255;
    }
    const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
    const index = applyPalette(data, palette, 'rgba4444');
    const ti = palette.findIndex((q) => q[3] === 0);
    gif.writeFrame(index, S, S, { palette, delay: GIF_DELAY, transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: 2, repeat: 0 });
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}
$$('#presets button').forEach((b) => b.addEventListener('click', async () => {
  if (!st.srcData) return;
  $$('#presets button').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
  $('#gifinfo').textContent = 'Making it…';
  $('#gifbox').hidden = false;
  try {
    gifBlob = await makeGif(b.dataset.p);
    gifPreset = b.dataset.p;
  } catch {
    $('#gifinfo').textContent = 'Could not load the GIF maker. Check your connection and try again.';
    return;
  }
  const url = URL.createObjectURL(gifBlob);
  $('#gifdk').src = url; $('#giflt').src = url;
  const kb = Math.round(gifBlob.size / 1024);
  $('#gifinfo').textContent = `${kb} KB · ${GIF_FRAMES} frames · ` + (gifBlob.size <= 1024 * 1024 ? 'fits Twitch' : 'too big for Twitch, simplify the art');
}));
$('#gifdl').addEventListener('click', () => { if (gifBlob) save(gifBlob, `${emoteName()}_${gifPreset}.gif`); });

/* ---------- shared data ---------- */
let globalsP = null;
const getGlobals = () => (globalsP ||= fetch('globals.json').then((r) => r.json()).catch(() => ({ emotes: [] })));
let topP = null;
const getTop = () => (topP ||= fetch('chat-top.json').then((r) => r.json()).catch(() => ({ emotes: [] })));

function emoteTile(e, extra) {
  const b = document.createElement('button');
  b.className = 'emo';
  b.type = 'button';
  b.title = 'Copy ' + e.n;
  const img = document.createElement('img');
  img.src = e.u; img.alt = e.n; img.loading = 'lazy'; img.width = 56; img.height = 56;
  const span = document.createElement('span');
  span.textContent = e.n;
  b.append(img, span);
  if (e.a) { const i = document.createElement('i'); i.className = 'mv'; i.textContent = 'moves'; b.append(i); }
  if (e.new) { const i = document.createElement('i'); i.textContent = 'new'; b.append(i); }
  if (extra) { const s = document.createElement('small'); s.textContent = extra; b.append(s); }
  b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(e.n); toast('Copied ' + e.n); } catch { toast(e.n); }
  });
  return b;
}

/* ---------- ideas ---------- */
let ideasDone = false;
async function fillIdeas() {
  if (ideasDone) return;
  ideasDone = true;
  const g = await getGlobals();
  const byName = new Map(g.emotes.map((e) => [e.n, e]));
  $$('[data-eg]').forEach((el) => {
    const e = byName.get(el.dataset.eg);
    if (!e) return;
    const img = document.createElement('img');
    img.src = e.u; img.alt = e.n; img.title = e.n; img.loading = 'lazy';
    el.replaceChildren(img);
  });
}

/* ---------- trending ---------- */
let trendDone = false;
function filterButtons(box, onPick) {
  $$('button', box).forEach((b) => b.addEventListener('click', () => {
    $$('button', box).forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    onPick(b.dataset.f);
  }));
}
async function fillTrending() {
  if (trendDone) return;
  trendDone = true;
  const [top, g] = await Promise.all([getTop(), getGlobals()]);

  const nf = new Intl.NumberFormat();
  const drawTop = (f) => {
    const list = top.emotes.filter((e) => f === 'all' || (f === 'moving' ? e.a : !e.a)).slice(0, 24);
    $('#topgrid').replaceChildren(...list.map((e) => emoteTile(e, nf.format(e.c) + '×')));
  };
  filterButtons($('#topf'), drawTop);
  drawTop('all');

  let gf = 'all';
  const drawG = () => {
    const q = $('#gq').value.trim().toLowerCase();
    const list = g.emotes.filter((e) => (gf === 'all' || (gf === 'moving' ? e.a : e.new)) && (!q || e.n.toLowerCase().includes(q)));
    $('#ggrid').replaceChildren(...list.map((e) => emoteTile(e)));
    if (!list.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = gf === 'new' ? 'Nothing new in the last two weeks.' : 'No match.'; $('#ggrid').append(p); }
  };
  filterButtons($('#gf'), (f) => { gf = f; drawG(); });
  $('#gq').addEventListener('input', drawG);
  drawG();
  if (g.updated) $('#gmeta').textContent = `${g.emotes.length} right now, ${g.emotes.filter((e) => e.a).length} of them move. Twitch changes these without warning; this list refreshes every day (last ${g.updated}).`;
}
