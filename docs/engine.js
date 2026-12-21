/* ARGUS | Transparent pixel features and spatial search. No DOM or network.
   The model is trained on the output of this exact file in Node. */
(function (root) {
  'use strict';
  const plane = (n) => new Float32Array(n);

  // Separable truncated box mean with constant work per pixel at any radius.
  function box(src, w, h, r) {
    const tmp = plane(src.length),
      out = plane(src.length);
    for (let y = 0; y < h; y++) {
      const j = y * w;
      let s = 0;
      for (let x = 0; x < Math.min(r, w); x++) s += src[j + x];
      for (let x = 0; x < w; x++) {
        if (x + r < w) s += src[j + x + r];
        if (x > r) s -= src[j + x - r - 1];
        tmp[j + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = 0; y < Math.min(r, h); y++) s += tmp[y * w + x];
      for (let y = 0; y < h; y++) {
        if (y + r < h) s += tmp[(y + r) * w + x];
        if (y > r) s -= tmp[(y - r - 1) * w + x];
        out[y * w + x] = s / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1);
      }
    }
    return out;
  }

  function median(hist, n) {
    if (!n) return 0;
    let s = 0;
    for (let i = 0; i < hist.length; i++) if ((s += hist[i]) >= n / 2) return i;
    return hist.length - 1;
  }

  // Input is planar R,G,B,NIR at 0.0025 reflectance increments.
  // Subtract the median valid paired shift before using signed changes.
  function bias(a, b, n, valid) {
    const shifts = new Array(4);
    let validCount = 0;
    for (let k = 0; k < 4; k++) {
      const bins = new Uint32Array(511);
      validCount = 0;
      for (let i = 0; i < n; i++) {
        if (valid && !valid[i]) continue;
        bins[255 + b[i + k * n] - a[i + k * n]]++;
        validCount++;
      }
      shifts[k] = validCount ? median(bins, validCount) - 255 : 0;
    }
    // Prevent large changes to the whole scene from being completely normalized away.
    for (let k = 0; k < 4; k++) shifts[k] = Math.max(-26, Math.min(26, shifts[k]));
    return { shifts, validCount };
  }
  function features(a, b, w, h, valid, offsets) {
    const n = w * h,
      cols = [],
      names = [];
    const add = (name, col) => {
      cols.push(col);
      names.push(name);
      return col;
    };
    const { shifts, validCount } = offsets || bias(a, b, n, valid);
    const vis = add('luminance shift', plane(n)),
      nir = add('NIR shift', plane(n)),
      mag = add('spectral distance', plane(n)),
      chroma = add('color shift', plane(n)),
      green = add('vegetation shift', plane(n)),
      water = add('water shift', plane(n)),
      low = add('lower vegetation index', plane(n)),
      high = add('higher vegetation index', plane(n)),
      shade = add('darker brightness', plane(n)),
      bright = add('lighter brightness', plane(n)),
      minN = add('lower NIR', plane(n)),
      maxN = add('higher NIR', plane(n)),
      delta = add('absolute brightness shift', plane(n)),
      raw = plane(n),
      l = plane(n),
      u = plane(n);
    for (let i = 0; i < n; i++) {
      const r = a[i],
        g = a[n + i],
        bl = a[2 * n + i],
        ir = a[3 * n + i],
        R = b[i],
        G = b[n + i],
        B = b[2 * n + i],
        I = b[3 * n + i];
      const dr = R - r - shifts[0],
        dg = G - g - shifts[1],
        db = B - bl - shifts[2],
        dn = I - ir - shifts[3];
      const va = (ir - r) / (ir + r + 2),
        vb = (I - R) / (I + R + 2);
      raw[i] = Math.sqrt((R - r) ** 2 + (G - g) ** 2 + (B - bl) ** 2);
      l[i] = (r + g + bl) / 3;
      u[i] = (R + G + B) / 3;
      vis[i] = (dr + dg + db) / 3;
      nir[i] = dn;
      mag[i] = Math.sqrt(dr * dr + dg * dg + db * db + dn * dn);
      chroma[i] = Math.abs(dr - dg) + Math.abs(dg - db);
      green[i] = vb - va;
      water[i] = (G - I) / (G + I + 2) - (g - ir) / (g + ir + 2);
      low[i] = Math.min(va, vb);
      high[i] = Math.max(va, vb);
      shade[i] = Math.min(l[i], u[i]);
      bright[i] = Math.max(l[i], u[i]);
      minN[i] = Math.min(ir, I);
      maxN[i] = Math.max(ir, I);
      delta[i] = Math.abs(vis[i]);
    }
    const edge = add('changed edges', plane(n)),
      strongest = add('edge contrast', plane(n)),
      weakest = plane(n);
    for (let i = 0; i < n; i++) {
      const j = i % w === w - 1 ? i : i + 1,
        k = i + w < n ? i + w : i;
      const ex = l[i] - l[j],
        ey = l[i] - l[k],
        fx = u[i] - u[j],
        fy = u[i] - u[k];
      edge[i] = Math.hypot(fx - ex, fy - ey);
      const e1 = Math.hypot(ex, ey),
        e2 = Math.hypot(fx, fy);
      strongest[i] = Math.max(e1, e2);
      weakest[i] = Math.min(e1, e2);
    }
    for (const r of [1, 4, 10]) {
      for (const c of [0, 1, 2, 4, 6, 7, 12, 13, 14]) {
        if (r === 1 && (c === 6 || c === 7)) continue;
        add(names[c] + ' / ' + (r * 2 + 1), box(cols[c], w, h, r));
      }
      if (r > 1) add('stable texture / ' + (r * 2 + 1), box(weakest, w, h, r));
    }
    return { cols, names, raw, shifts, validCount };
  }

  function predict(cols, model, valid) {
    const n = cols[0].length,
      out = plane(n);
    out.fill(model.bias);
    // Trees use [column, split, left index, right index] or [leaf value].
    for (const tree of model.trees) {
      const nodes = tree.map((t) =>
        t.length === 1
          ? { leaf: true, v: t[0] }
          : { leaf: false, x: cols[t[0]], t: t[1], a: t[2], b: t[3] },
      );
      for (let i = 0; i < n; i++) {
        let p = nodes[0];
        while (!p.leaf) p = nodes[p.x[i] <= p.t ? p.a : p.b];
        out[i] += p.v;
      }
    }
    for (let i = 0; i < n; i++) out[i] = valid && !valid[i] ? 0 : 1 / (1 + Math.exp(-out[i]));
    return out;
  }

  // Greedy nonmaximum suppression on local mean evidence. Scores are for
  // ordering only. Distance is in 10 m grid cells, not geographic degrees.
  function peaks(field, w, h, { count = 5, spacing = 50, radius = 6, valid = null, floor = 0 } = {}) {
    const s = box(field, w, h, radius),
      out = [];
    const cover = valid ? box(valid, w, h, radius) : null;
    for (let i = 0; i < s.length; i++) if (cover && cover[i] < 0.9) s[i] = -1;
    for (let j = 0; j < count; j++) {
      let best = -1,
        v = floor;
      for (let i = 0; i < s.length; i++)
        if (s[i] > v) {
          best = i;
          v = s[i];
        }
      if (best < 0) break;
      const x = best % w,
        y = Math.floor(best / w);
      out.push({ x, y, score: v });
      for (let dy = -spacing; dy <= spacing; dy++) {
        if (y + dy < 0 || y + dy >= h) continue;
        const dx = Math.floor(Math.sqrt(spacing * spacing - dy * dy));
        s.fill(-1, (y + dy) * w + Math.max(0, x - dx), (y + dy) * w + Math.min(w, x + dx + 1));
      }
    }
    return out;
  }
  const api = { box, bias, features, predict, peaks };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Argus = api;
})(globalThis);
