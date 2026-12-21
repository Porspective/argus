/* ARGUS urban expansion features and scoring, shared by the browser and
 * the training bridge. Future labels enter outcomes(), never features(). */
(function (root) {
  'use strict';
  const side = 8,
    samples = side * side,
    scale = 0.32; // km, approximate at map center
  const valid = (c) => c === 1 || c === 2 || c === 4 || c === 5 || c === 7 || c === 8 || c === 9 || c === 11;
  const free = (c) => c === 2 || c === 5 || c === 8 || c === 11;
  const densityNames = [
    'built',
    'before',
    'gains',
    'losses',
    'fresh',
    'unstable',
    'eligible',
    'water',
    'tree',
    'crop',
    'bare',
    'open',
    'valid',
    'ever',
  ];
  const contextNames = [
    'built',
    'gains',
    'losses',
    'fresh',
    'unstable',
    'eligible',
    'water',
    'tree',
    'crop',
    'bare',
    'open',
    'valid',
  ];
  const featuresList = densityNames.concat(['edge', 'nearGrowth', 'contact']);
  for (const r of [1, 3, 7]) for (const name of contextNames) featuresList.push(name + '_' + r);
  featuresList.push(
    'urbanMean',
    'growthMean',
    'lossMean',
    'distBuilt',
    'distGrowth',
    'coreContrast',
    'growthContrast',
  );
  const ok = (t) => {
    if (!t) throw Error('Incomplete annual maps. Try again or move the pin.');
  };
  const arr = (n) => new Float32Array(n);
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  function arrays(n, keys) {
    return Object.fromEntries(keys.map((name) => [name, arr(n)]));
  }
  function bounds(w, r, fn) {
    for (let y = 0; y < w; y++) {
      const v = Math.max(0, y - r),
        b = Math.min(w, y + r + 1);
      for (let x = 0; x < w; x++) fn(y * w + x, Math.max(0, x - r), v, Math.min(w, x + r + 1), b);
    }
  }
  function smooth(values, w, r) {
    const s = w + 1,
      table = new Float64Array(s * s),
      out = arr(values.length);
    for (let y = 0; y < w; y++)
      for (let x = 0, sum = 0; x < w; x++) {
        sum += values[y * w + x];
        table[(y + 1) * s + x + 1] = sum + table[y * s + x + 1];
      }
    bounds(w, r, (i, l, t, a, b) => {
      out[i] =
        (table[b * s + a] - table[t * s + a] - table[b * s + l] + table[t * s + l]) / ((a - l) * (b - t));
    });
    return out;
  }
  function distance(values, w, threshold) {
    const d = Float32Array.from(values, (v) => (v >= threshold ? 0 : 32));
    // Two passes of the 8-connected chamfer distance on the coarse grid.
    for (const f of [1, -1])
      for (let k = 0; k < d.length; k++) {
        const i = f === 1 ? k : d.length - 1 - k,
          x = i % w;
        if (!d[i]) continue;
        const j = i - f * w;
        if (x - f >= 0 && x - f < w) d[i] = Math.min(d[i], d[i - f] + 1);
        if (j < 0 || j >= d.length) continue;
        d[i] = Math.min(d[i], d[j] + 1);
        if (x > 0) d[i] = Math.min(d[i], d[j - 1] + Math.SQRT2);
        if (x + 1 < w) d[i] = Math.min(d[i], d[j + 1] + Math.SQRT2);
      }
    return d;
  }
  function features(frames) {
    ok(frames.length === 4);
    const [a, b, c, d] = frames,
      n = Math.sqrt(a.length),
      w = n / side,
      l = w * w;
    ok(Number.isInteger(w) && w > 0 && frames.every((v) => v.length === a.length));
    const F = arrays(l, featuresList),
      eligible = new Uint8Array(n * n),
      change = new Uint8Array(n * n);
    for (let j = 0; j < a.length; j++) {
      const x = j % n,
        y = Math.floor(j / n),
        i = Math.floor(y / side) * w + Math.floor(x / side);
      if (!valid(a[j]) || !valid(b[j]) || !valid(c[j]) || !valid(d[j])) continue;
      const p = a[j] === 7,
        q = b[j] === 7,
        u = c[j] === 7,
        v = d[j] === 7;
      F.valid[i]++;
      F.before[i] += p && q;
      F.built[i] += u && v;
      F.ever[i] += p || q || u || v;
      F.unstable[i] += p !== q || u !== v;
      F.fresh[i] += !p && !q && !u && v;
      if (!p && !q && u && v) {
        F.gains[i]++;
        change[j] = 1;
      } else if (p && q && !u && !v) {
        F.losses[i]++;
        change[j] = 2;
      }
      F.water[i] += c[j] === 1 || d[j] === 1 || c[j] === 4 || d[j] === 4;
      F.tree[i] += d[j] === 2;
      F.crop[i] += d[j] === 5;
      F.bare[i] += d[j] === 8;
      F.open[i] += d[j] === 11;
      if (free(c[j]) && free(d[j]) && !p && !q) {
        eligible[j] = 1;
        F.eligible[i]++;
        if (x > 0 && x < n - 1 && y > 0 && y < n - 1) {
          let walls = 0;
          for (const k of [j - 1, j + 1, j - n, j + n]) {
            if (c[k] === 7 && d[k] === 7) {
              walls++;
              if (valid(a[k]) && valid(b[k]) && a[k] !== 7 && b[k] !== 7) F.nearGrowth[i]++;
            }
          }
          if (walls > 0) F.edge[i]++;
          F.contact[i] += walls;
        }
      }
    }
    for (const name of featuresList.slice(0, densityNames.length + 3)) {
      const v = F[name];
      for (let i = 0; i < l; i++) v[i] /= samples;
    }
    for (const r of [1, 3, 7]) for (const name of contextNames) F[name + '_' + r] = smooth(F[name], w, r);
    F.urbanMean.fill(mean(F.built));
    F.growthMean.fill(mean(F.gains));
    F.lossMean.fill(mean(F.losses));
    F.distBuilt = distance(F.built, w, 0.1);
    F.distGrowth = distance(F.gains, w, 0.045);
    const mask = new Uint8Array(l);
    for (let i = 0; i < l; i++) {
      F.coreContrast[i] = F.built_1[i] - F.built_7[i];
      F.growthContrast[i] = F.gains_1[i] - F.gains_7[i];
      // Do not rank cells dominated by water, already paved, or mostly missing.
      mask[i] = +(F.eligible[i] >= 0.125 && F.valid[i] >= 0.875 && F.water[i] <= 0.5);
    }
    return { n, w, l, F, mask, eligible, change };
  }
  function outcomes(h, after) {
    const [a, b] = after;
    ok(after.length === 2 && a.length === h.eligible.length && b.length === a.length);
    const y = arr(h.l),
      seen = arr(h.l),
      actual = new Uint8Array(a.length);
    for (let j = 0; j < a.length; j++) {
      if (!h.eligible[j] || !valid(a[j]) || !valid(b[j])) continue;
      const i = Math.floor(Math.floor(j / h.n) / side) * h.w + Math.floor((j % h.n) / side);
      seen[i] += 1 / samples;
      if (a[j] === 7 && b[j] === 7) {
        y[i] += 1 / samples;
        actual[j] = 1;
      }
    }
    return { y, seen, actual };
  }
  function score(h, model) {
    ok(model.fields.join() === featuresList.join());
    const cols = model.fields.map((k) => h.F[k]),
      result = arr(h.l);
    for (let i = 0; i < h.l; i++) {
      if (!h.mask[i]) continue;
      let sum = model.base;
      for (const tree of model.trees) {
        let p = 0;
        while (tree[p][0] >= 0) {
          const [j, v, left, right] = tree[p];
          p = cols[j][i] <= v ? left : right;
        }
        sum += tree[p][1];
      }
      const avg = model.link === 'log' ? Math.exp(sum) : sum;
      result[i] = Math.min(h.F.eligible[i], Math.max(0, avg) * (model.rate ? h.F.eligible[i] : 1));
    }
    return result;
  }
  function baseline(h, method = 'momentum') {
    const f = h.F,
      values = arr(h.l);
    for (let i = 0; i < h.l; i++)
      if (h.mask[i]) {
        const local = f.built_1[i];
        values[i] =
          method === 'edge'
            ? f.eligible[i] * Math.sqrt(local)
            : f.eligible[i] * (f.gains[i] + 2 * f.gains_1[i] + f.gains_3[i]) * 0.25;
      }
    return values;
  }
  function rank(values, mask) {
    const valid = [];
    for (let j = 0; j < values.length; j++) if (mask[j]) valid.push(j);
    return valid.sort((a, b) => values[b] - values[a] || a - b);
  }
  function check(h, outcome, values) {
    const mask = h.mask.map((m, i) => (m && outcome.seen[i] >= 0.95 * h.F.eligible[i] ? 1 : 0));
    const order = rank(values, mask),
      k = Math.ceil(order.length * 0.1);
    const hits = order.slice(0, k).reduce((a, i) => a + outcome.y[i], 0);
    const total = order.reduce((a, i) => a + outcome.y[i], 0);
    return {
      cells: order.length,
      k,
      hits: hits * samples,
      total: total * samples,
      capture: total > 0 ? hits / total : null,
    };
  }
  const api = {
    featuresList,
    features,
    outcomes,
    score,
    baseline,
    check,
    rank,
    smooth,
    scale,
    side,
    samples,
    valid,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Growth = api;
})(typeof self !== 'undefined' ? self : globalThis);
