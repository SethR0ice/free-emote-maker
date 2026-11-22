import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoKey, cutAlpha } from '../key.js';

// w x h image filled with one colour; returns RGBA bytes
function img(w, h, rgb) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set([...rgb, 255], i * 4);
  return d;
}
const px = (d, w, x, y, rgb) => d.set([...rgb, 255], (y * w + x) * 4);
const alpha = (d, w, x, y) => d[(y * w + x) * 4 + 3];

test('autoKey picks the shared corner colour', () => {
  const d = img(8, 8, [255, 255, 255]);
  px(d, 8, 7, 7, [10, 200, 10]); // one odd corner
  assert.deepEqual(autoKey(d, 8, 8), [255, 255, 255]);
});

test('autoKey returns null when the image is already transparent', () => {
  const d = new Uint8ClampedArray(4 * 4 * 4); // all alpha 0
  assert.equal(autoKey(d, 4, 4), null);
});

test('edge flood keeps background-coloured pixels enclosed by the art', () => {
  // 9x9 white, a red ring at x/y 2..6, white inside the ring at 4,4
  const w = 9, d = img(w, w, [255, 255, 255]);
  for (let i = 2; i <= 6; i++) for (const [x, y] of [[i, 2], [i, 6], [2, i], [6, i]]) px(d, w, x, y, [220, 0, 0]);
  const o = cutAlpha(d, new Uint8ClampedArray(d), w, w, [255, 255, 255], { edges: true });
  assert.equal(alpha(o, w, 0, 0), 0, 'outer background removed');
  assert.equal(alpha(o, w, 2, 2), 255, 'ring kept');
  assert.equal(alpha(o, w, 4, 4), 255, 'white inside the ring kept');
  const g = cutAlpha(d, new Uint8ClampedArray(d), w, w, [255, 255, 255], { edges: false });
  assert.equal(alpha(g, w, 4, 4), 0, 'global key removes it');
});

test('soft band fades alpha instead of a hard edge', () => {
  const w = 3, d = img(w, 1, [255, 255, 255]);
  px(d, w, 1, 0, [210, 210, 210]); // distance 45: between thr 36 and thr+soft 54
  const o = cutAlpha(d, new Uint8ClampedArray(d), w, 1, [255, 255, 255], { thr: 36, soft: 18, edges: false });
  assert.ok(o[7] > 0 && o[7] < 255, `partial alpha, got ${o[7]}`);
});

test('1024x1024 cut runs in well under a second', () => {
  const w = 1024, d = img(w, w, [0, 255, 0]);
  const t = performance.now();
  cutAlpha(d, new Uint8ClampedArray(d), w, w, [0, 255, 0]);
  assert.ok(performance.now() - t < 1000);
});
