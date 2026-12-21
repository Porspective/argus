/* Compact lossless evidence planes, interpretable labels, measurements and rendering. */
(function (root) {
  'use strict';
  const ratio = (a, b) => (a - b) / (a + b + 2);
  function encode(result, model) {
    const { field, rgb, valid, ...meta } = result;
    const bytes = new Uint8Array(3 * valid.length);
    for (let i = 0; i < valid.length; i++) {
      bytes[i * 3] = Math.min(255, Math.floor(field[i] * 255));
      bytes[i * 3 + 1] = Math.min(255, Math.floor(rgb[i]));
      bytes[i * 3 + 2] = valid[i] + 2 * (field[i] >= model.threshold) + 4 * (rgb[i] >= model.baseline);
    }
    return { bytes, meta };
  }
  function sample(arr, w, x, y, r = 10) {
    const n = w * w,
      stats = [0, 0, 0, 0];
    let nGood = 0,
      inside = 0,
      ndvi = 0,
      ndwi = 0,
      water = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(y + r, w - 1); j++) {
      for (let k = Math.max(0, x - r); k <= Math.min(x + r, w - 1); k++) {
        const i = j * w + k;
        if ((k - x) ** 2 + (j - y) ** 2 > r * r) continue;
        inside++;
        const q = arr[4 * n + i];
        if (q < 4 || q > 6) continue;
        nGood++;
        water += +(q === 6);
        for (let b = 0; b < 4; b++) stats[b] += arr[b * n + i];
        ndvi += ratio(arr[n * 3 + i], arr[i]);
        ndwi += ratio(arr[n + i], arr[n * 3 + i]);
      }
    }
    if (nGood < inside * 0.65 || nGood === 0) return null;
    const values = stats.map((v) => v / nGood);
    return {
      values,
      ndvi: ndvi / nGood,
      ndwi: ndwi / nGood,
      brightness: (values[0] + values[1] + values[2]) / 1200,
      water: water / nGood,
      nGood,
      inside,
    };
  }
  function describe(a, b) {
    if (!a || !b) return 'Low visibility';
    if (a.water > 0.6 && b.water < 0.25) return 'Water to surface';
    if (b.water > 0.6 && a.water < 0.25) return 'Surface to water';
    if (a.ndvi - b.ndvi > 0.23 && a.ndvi > 0.37) return 'Vegetation loss';
    if (b.ndvi - a.ndvi > 0.23 && b.ndvi > 0.37) return 'Greener surface';
    if (b.brightness - a.brightness > 0.06) return 'Brighter surface';
    if (a.brightness - b.brightness > 0.06) return 'Darker surface';
    if (a.water > 0.6 && b.water > 0.6) return 'Water color shift';
    return 'Surface change';
  }
  // Breakpoint at the split that minimizes within-segment squared differences
  // of mean RGB and NIR reflectance. Two clear dates per side are required.
  function trace(values) {
    const obs = values.filter((t) => t.reading);
    if (obs.length < 4) return null;
    const mean = (a) =>
      a[0].reading.values.map((_, k) => a.reduce((s, t) => s + t.reading.values[k], 0) / a.length);
    const d2 = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
    const loss = (rows) => {
      const m = mean(rows);
      return rows.reduce((s, t) => s + d2(t.reading.values, m), 0);
    };
    const base = loss(obs);
    let best = { error: Infinity };
    for (let k = 2; k <= obs.length - 2; k++) {
      const left = obs.slice(0, k),
        right = obs.slice(k),
        error = loss(left) + loss(right);
      if (error < best.error) best = { error, k, distance: Math.sqrt(d2(mean(left), mean(right))) / 2 };
    }
    if (!base || best.distance < 7 || best.error / base > 0.48) return null;
    return { start: obs[best.k - 1].date, end: obs[best.k].date, after: obs.length - best.k };
  }
  // Fixed tone mapping across dates. A shoulder retains bright roof detail.
  function render(src, w, band, stretch = 1) {
    const n = w * w,
      rgba = new Uint8ClampedArray(n * 4);
    const red = new Uint8ClampedArray(256),
      green = red.slice(),
      blue = red.slice();
    const tone = (x) => 263 * (1 - Math.exp((-Math.max(0, x) * stretch) / 72));
    for (let i = 0; i < 256; i++) {
      red[i] = tone(i - 1);
      green[i] = tone(i * 1.055 - 1);
      blue[i] = tone(i * 1.13 - 1);
    }
    const mono = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = src[i],
        g = src[i + n],
        b = src[i + 2 * n],
        ir = src[i + 3 * n];
      const j = i * 4;
      if (band === 'vegetation') {
        const nd = ratio(ir, r),
          v = Math.max(0, Math.min(1, (nd - 0.04) / 0.68));
        rgba[j] = nd < -0.08 ? 46 : 218 - v * 187;
        rgba[j + 1] = nd < -0.08 ? 115 : 204 - v * 66;
        rgba[j + 2] = nd < -0.08 ? 161 : 166 - v * 92;
      } else if (band === 'infrared') {
        rgba[j] = red[ir];
        rgba[j + 1] = green[r];
        rgba[j + 2] = blue[g];
      } else {
        rgba[j] = red[r];
        rgba[j + 1] = green[g];
        rgba[j + 2] = blue[b];
      }
      mono[i] = rgba[j] * 0.29 + rgba[j + 1] * 0.55 + rgba[j + 2] * 0.16;
      rgba[j + 3] = 255;
    }
    if (band !== 'vegetation')
      for (let y = 1; y < w - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x,
            j = i * 4;
          const sharp = (mono[i] - (mono[i - 1] + mono[i + 1] + mono[i - w] + mono[i + w]) * 0.25) * 0.42;
          for (let k = 0; k < 3; k++) rgba[j + k] += sharp + (rgba[j + k] - mono[i]) * 0.12;
        }
    return rgba;
  }
  // Flood fill distinct four-connected areas. Keep a real flagged cell nearest
  // the mean location, since the centroid can fall in a hole or outside a crescent.
  function patches(bytes, w, minCells = 50) {
    const n = w * w,
      seen = new Uint8Array(n),
      queue = new Uint32Array(n),
      out = [];
    for (let i = 0; i < n; i++) {
      if (seen[i] || !(bytes[3 * i + 2] & 2)) continue;
      let size = 1,
        sx = 0,
        sy = 0,
        left = w,
        top = w,
        right = 0,
        bottom = 0;
      queue[0] = i;
      seen[i] = 1;
      function add(j) {
        if (!seen[j] && bytes[3 * j + 2] & 2) {
          queue[size++] = j;
          seen[j] = 1;
        }
      }
      for (let j = 0; j < size; j++) {
        const cell = queue[j],
          x = cell % w,
          y = (cell / w) | 0;
        sx += x;
        sy += y;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        if (x > 0) add(cell - 1);
        if (x + 1 < w) add(cell + 1);
        if (y > 0) add(cell - w);
        if (y + 1 < w) add(cell + w);
      }
      if (size < minCells) continue;
      let distance = Infinity,
        best = 0;
      for (let j = 0; j < size; j++) {
        const cell = queue[j],
          d = ((cell % w) - sx / size) ** 2 + (((cell / w) | 0) - sy / size) ** 2;
        if (d < distance) {
          distance = d;
          best = cell;
        }
      }
      out.push({ x: best % w, y: (best / w) | 0, size, left, top, right, bottom });
    }
    return out.sort((a, b) => b.size - a.size);
  }
  const api = { patches, render, encode, sample, describe, trace };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Field = api;
})(globalThis);
