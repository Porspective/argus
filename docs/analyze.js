/* The same prediction path runs in the static site worker and Node tests. */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' ? require('./engine.js') : root.Argus;
  function clear(k) {
    return k === 4 || k === 5 || k === 6;
  }
  function mask(a, b, w, h) {
    const n = w * h;
    const valid = new Uint8Array(n);
    for (let i = 0; i < n; i++) valid[i] = +(clear(a[n * 4 + i]) && clear(b[n * 4 + i]));
    const means = E.box(valid, w, h, 2);
    for (let i = 0; i < n; i++) valid[i] = +(means[i] > 0.999);
    return valid;
  }

  function fast(cols, model, valid, wasm) {
    const n = valid.length;
    if (!wasm) return E.predict(cols, model, valid);
    const { memory, run } = wasm;
    const stride = 65536,
      buf = new Float32Array(memory.buffer);
    if (n > stride || buf.length !== stride * (cols.length + 1)) throw Error('Invalid feature block');
    for (let j = 0; j < cols.length; j++) buf.set(cols[j], stride * j);
    const out = buf.subarray(stride * cols.length, stride * cols.length + n);
    out.fill(model.bias);
    run(n * 4);
    for (let i = 0; i < n; i++) out[i] = valid[i] ? 1 / (1 + Math.exp(-out[i])) : 0;
    return out;
  }

  // A ten-pixel box radius plus one extra pixel for forward differences
  // keeps interior values continuous at each band boundary.
  function compute(a, b, w, h, model, wasm, valid, progress) {
    const n = w * h,
      field = new Float32Array(n),
      rgb = new Float32Array(n);
    const offsets = E.bias(a, b, n, valid);
    const rows = Math.floor(65536 / w) - 22;
    if (rows < 1) throw Error('Raster too wide for this engine.');
    for (let y = 0; y < h; y += rows) {
      const lo = Math.max(0, y - 11),
        hi = Math.min(h, y + rows + 11),
        len = w * (hi - lo);
      function read(buf) {
        const p = new Uint8Array(len * 4);
        for (let j = 0; j < 4; j++) p.set(buf.subarray(n * j + lo * w, n * j + hi * w), len * j);
        return p;
      }
      const cut = valid.subarray(lo * w, hi * w);
      const { cols, raw } = E.features(read(a), read(b), w, hi - lo, cut, offsets);
      const val = fast(cols, model, cut, wasm);
      const start = (y - lo) * w,
        end = start + Math.min(rows, h - y) * w;
      field.set(val.subarray(start, end), y * w);
      rgb.set(raw.subarray(start, end), y * w);
      if (progress) progress(Math.min(y + rows, h) / h);
    }
    return { field, rgb, offsets };
  }
  function scan(a, b, w, h, model, wasm, progress) {
    const n = w * h,
      valid = mask(a, b, w, h);
    const { field, rgb, offsets } = compute(a, b, w, h, model, wasm, valid, progress);
    if (offsets.validCount < n * 0.6) throw Error('Less than 60% clear after masking. Try another season.');
    // Do not force a top five from noise. Also handle the exact same image.
    let count = 0,
      total = 0;
    for (let i = 0; i < n; i++) {
      if (!valid[i] || (rgb[i] < 2 && Math.abs(a[i + n * 3] - b[i + n * 3]) < 2)) {
        field[i] = 0;
        rgb[i] = 0;
      }
      if (field[i] >= model.threshold) count++;
      if (rgb[i] >= model.baseline) total++;
    }
    const hits = E.peaks(field, w, h, { valid, count: 10, floor: 0.38 });
    const simple = E.peaks(rgb, w, h, { valid, count: 10, floor: 25 });
    return { field, rgb, valid, offsets, hits, simple, count, total };
  }
  const api = { compute, mask, scan, fast, clear };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Analyze = api;
})(globalThis);
