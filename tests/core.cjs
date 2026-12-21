'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const E = require('../docs/engine.js'),
  A = require('../docs/analyze.js'),
  F = require('../docs/field.js'),
  Earth = require('../docs/earth.js');
const model = require('../docs/model.json'),
  benchmark = require('../docs/benchmark.json');
const file = (n) => fs.readFileSync(path.join(__dirname, '../docs', n));
const wasm = new WebAssembly.Instance(new WebAssembly.Module(file('trees.wasm'))).exports;
function grid(w, h, seed = 9) {
  const n = w * h,
    out = new Uint8Array(n * 5);
  for (let i = 0; i < n * 4; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out[i] = (seed >>> 24) % 123;
  }
  out.fill(4, 4 * n);
  return out;
}
test('published benchmark belongs to this exact model', () => {
  assert.equal(
    crypto.createHash('sha256').update(file('model.json')).digest('hex'),
    benchmark.sha256,
  );
  assert.equal(benchmark.cities.length, 10);
  for (const k of ['model', 'baseline']) {
    const m = benchmark[k];
    for (const field of ['tp', 'fp', 'fn', 'tn', 'hits', 'slots']) {
      assert.equal(
        m[field],
        benchmark.cities.reduce((n, row) => n + row[k][field], 0),
      );
    }
    assert.equal(m.tp + m.fp + m.fn + m.tn, 3077936);
    assert.equal(+((2 * m.tp) / (2 * m.tp + m.fp + m.fn)).toFixed(5), m.f1);
  }
});
test('same-pair and flat, uniformly illuminated controls', () => {
  const w = 144,
    a = grid(w, w),
    s = A.scan(a, a, w, w, model, wasm);
  assert.equal(s.count, 0);
  assert.equal(s.hits.length, 0);
  assert.equal(s.simple.length, 0);
  const b = new Uint8Array(a);
  b.fill(25, 0, 4 * w * w);
  const c = b.slice();
  c.fill(27, 0, 4 * w * w);
  const light = A.scan(b, c, w, w, model, wasm);
  assert.equal(light.count, 0);
});
test('cloud and missing pixels remove neighboring evidence, empty crop refuses to score', () => {
  const w = 32,
    n = w * w,
    a = grid(w, w),
    b = a.slice();
  b[4 * n + 16 * w + 16] = 9;
  const mask = A.mask(a, b, w, w);
  assert.equal(
    mask.reduce((a, b) => a + b),
    n - 25,
  );
  b.fill(8, n * 4);
  assert.throws(() => A.scan(a, b, w, w, model, wasm), /60%/);
});
test('blocked WebAssembly and full JS agree on every synthetic pixel including seams', () => {
  const w = 524,
    h = 249,
    n = w * h,
    a = grid(w, h),
    b = grid(w, h, 55);
  const valid = new Uint8Array(n).fill(1);
  valid.fill(0, 100, 2024);
  const f = E.features(a, b, w, h, valid);
  assert.deepEqual(f.names, model.names);
  const expected = E.predict(f.cols, model, valid),
    result = A.compute(a, b, w, h, model, wasm, valid);
  assert.deepEqual(Buffer.from(result.field.buffer), Buffer.from(expected.buffer));
  assert.deepEqual(Buffer.from(result.rgb.buffer), Buffer.from(f.raw.buffer));
});
test('peak suppression uses grid distance and respects gaps', () => {
  const w = 180,
    arr = new Float32Array(w * w),
    valid = new Uint8Array(w * w).fill(1);
  for (const [x, y, val] of [
    [13, 10, 0.9],
    [35, 10, 0.7],
    [130, 120, 0.6],
  ]) {
    for (let i = -7; i <= 7; i++) arr.fill(val, (y + i) * w + x - 7, (y + i) * w + x + 8);
  }
  const result = E.peaks(arr, w, w, { valid, floor: 0.38 });
  assert.equal(result.length, 2);
  assert(result[0].x < 15 && result[1].x > 120);
});
test('breakpoint requires persistence and rejects isolated spikes', () => {
  const trace = (series) =>
    F.trace(series.map((x, i) => ({ date: i, reading: { values: [x, x, x, x] } })));
  assert.equal(trace([0, 0, 0, 42, 42, 42]).end, 3);
  assert.equal(trace([0, 0, 42, 0, 0, 0]), null);
  assert.equal(trace([3, 3, 3, 3, 3, 3]), null);
  assert.equal(trace([2, 4, 40]), null);
});
test('known coordinates round-trip in both hemispheres and use correct axis order', () => {
  const g = require('../docs/data/berlin/frames.json').grid;
  const ll = Earth.lonlat(g, 427.5, 432.5);
  assert(Math.abs(ll[0] - 13.79183565) < 1e-6 && Math.abs(ll[1] - 52.39639881) < 1e-6);
  for (const [epsg, point] of [
    [32633, ll],
    [32756, [151.21, -33.87]],
    [32614, [-97.6, 35.47]],
  ]) {
    const p = Earth.projector(epsg),
      xy = p.forward(point),
      back = p.inverse(xy);
    assert(Math.max(...point.map((v, i) => Math.abs(v - back[i]))) < 1e-7);
  }
  assert.throws(() => Earth.projector(4326));
});
test('seven examples retain a valid source chain, counts and distinct dates', () => {
  let n = 0;
  for (const name of ['nyc', 'berlin', 'austin', 'hk', 'vegas', 'norman', 'phoenix']) {
    const info = require('../docs/data/' + name + '/frames.json');
    const r = require('../docs/data/' + name + '/result.json');
    assert(r.count > 0 && r.count < r.offsets.validCount);
    assert.equal(new Set(info.frames.map((f) => f.date)).size, info.frames.length);
    for (const f of info.frames) {
      n++;
      assert(Earth.validId.test(f.id));
      assert.equal(Earth.source(f.id), f.source);
      assert.equal(file('data/' + name + '/' + f.date + '.webp').toString('ascii', 8, 12), 'WEBP');
    }
  }
  assert.equal(n, 52);
});
test('unsafe lookups and unsupported raster headers stop before use', async () => {
  assert.equal(Earth.span(2024, 1), '2024-01-01T00:00:00Z/2024-03-31T23:59:59Z');
  assert.equal(Earth.span(2025, 10).slice(-20), '2025-12-31T23:59:59Z');
  await assert.rejects(Earth.item('../foo'));
  await assert.rejects(Earth.select({ lat: 87, lon: 0, years: [2019, 2020], month: 1 }));
  await assert.rejects(Earth.select({ lat: 0, lon: 0, years: [2025, 2020], month: 1 }));
  assert.throws(() => Earth.header(new ArrayBuffer(32)));
});
test('patch grouping keeps diagonal cells separate and anchors inside a flagged cell', () => {
  const w = 6,
    bytes = new Uint8Array(w * w * 3);
  for (const i of [0, 1, 2, 6, 8, 12, 13, 14, 21, 22]) bytes[i * 3 + 2] = 3;
  const parts = F.patches(bytes, w, 1);
  assert.deepEqual(
    parts.map((p) => p.size),
    [8, 2],
  );
  for (const p of parts) assert(bytes[(p.y * w + p.x) * 3 + 2] & 2);
  assert.equal(F.patches(bytes, w, 5).length, 1);
});
test('packed output keeps the exact binary decision at the model threshold', () => {
  const v = Float32Array.from([model.threshold - 0.0001, model.threshold + 0.0001]);
  const encoded = F.encode(
    { field: v, rgb: new Float32Array(2), valid: Uint8Array.from([1, 1]) },
    model,
  );
  assert.equal(encoded.bytes[2], 1);
  assert.equal(encoded.bytes[5], 3);
});

test('a transient asset failure retries, a permanent missing file stops immediately', async (t) => {
  let calls = 0;
  const mock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls++;
    if (calls === 1) return new Response('busy', { status: 503 });
    assert.equal(options.cache, 'reload');
    return new Response('{"ok":true}');
  });
  assert.deepEqual(await Earth.asset('example.json'), { ok: true });
  assert.equal(calls, 2);
  mock.mock.mockImplementation(async () => new Response('gone', { status: 404 }));
  await assert.rejects(Earth.asset('missing.webp', 'blob'), /404/);
  assert.equal(mock.mock.callCount(), 3);
});
