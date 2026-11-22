// Background removal for emotes. Pure functions on RGBA pixel arrays, so they run
// in the browser (studio.js) and in Node (test/key.test.mjs) without a canvas.

// Background colour guess: the most common corner colour, or null if two or more
// corners are already see-through.
export function autoKey(d, w, h) {
  const at = (x, y) => { const p = (y * w + x) * 4; return [d[p], d[p + 1], d[p + 2], d[p + 3]]; };
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
  if (corners.filter((c) => c[3] < 10).length >= 2) return null;
  let best = corners[0], bestN = 0;
  for (const c of corners) {
    const n = corners.filter((o) => Math.max(Math.abs(o[0] - c[0]), Math.abs(o[1] - c[1]), Math.abs(o[2] - c[2])) < 24).length;
    if (n > bestN) { best = c; bestN = n; }
  }
  return best.slice(0, 3);
}

// Writes new alpha values into `o` (a copy of `s`). Pixels within `thr` of the key
// colour go fully clear, pixels within thr+soft fade, the rest are kept.
// With `edges` on, only background connected to the image border is removed
// (a flood fill from the edges), so the same colour inside the art survives:
// white eyes on a white background stay white.
export function cutAlpha(s, o, w, h, key, { thr = 36, soft = 18, edges = true } = {}) {
  if (!key) return o;
  const n = w * h;
  const [kr, kg, kb] = key;
  soft = Math.max(1, soft);
  const lim = thr + soft;
  const dist = new Uint16Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    dist[i] = Math.max(Math.abs(s[p] - kr), Math.abs(s[p + 1] - kg), Math.abs(s[p + 2] - kb));
  }
  let hit = null;
  if (edges) {
    hit = new Uint8Array(n);
    const q = new Int32Array(n); // each pixel is queued at most once: O(n) time and memory
    let qh = 0, qt = 0;
    const push = (i) => { if (!hit[i] && (dist[i] < lim || s[i * 4 + 3] < 10)) { hit[i] = 1; q[qt++] = i; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (qh < qt) {
      const i = q[qh++], x = i % w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < n - w) push(i + w);
    }
  }
  for (let i = 0, p = 3; i < n; i++, p += 4) {
    if (hit && !hit[i]) continue;
    const d = dist[i];
    if (d >= lim) continue;
    o[p] = d <= thr ? 0 : o[p] * ((d - thr) / soft);
  }
  return o;
}
