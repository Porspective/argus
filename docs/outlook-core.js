/* Geographical interpretation of the land-cover model. No geocoder text,
 * price, zoning assumption or local permit information enters the ranker. */
(function (root) {
  'use strict';
  const G = typeof module !== 'undefined' ? require('./growth.js') : root.Growth;
  const C = typeof module !== 'undefined' ? require('./cover.js') : root.Cover;
  const compass = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const period = (n) => Math.max(1, Math.ceil(n / 10));
  function bearing(x, y) {
    return (Math.round((Math.atan2(x, -y) * 4) / Math.PI) + 8) % 8;
  }
  const round = (n) => Math.round(n * 100) / 100;
  function direction(values, w) {
    const bins = new Float64Array(8);
    for (let i = 0; i < values.length; i++) {
      const x = (i % w) + 0.5 - w / 2,
        y = Math.floor(i / w) + 0.5 - w / 2;
      if (x * x + y * y > (w / 2) ** 2 || x * x + y * y < 1) continue;
      bins[bearing(x, y)] += values[i];
    }
    const total = sum(bins),
      rank = Array.from(bins.keys()).sort((a, b) => bins[b] - bins[a]);
    const lead = total ? bins[rank[0]] / total : 0;
    // A leader needs a practical margin. A near-tie can switch direction
    // when a user nudges a pin by one or two land-cover samples.
    const margin = total ? (bins[rank[0]] - bins[rank[1]]) / total : 0;
    return {
      values: [...bins].map((v) => (total ? v / total : 0)),
      margin,
      runner: rank[1],
      name: lead < 0.18 || margin < 0.04 ? 'Mixed' : compass[rank[0]],
      key: rank[0],
      lead,
    };
  }
  // Candidate centers must themselves rank in the top decile. Spread out the
  // pins, then summarize a 5 x 5 neighborhood around each for review.
  function candidates(h, forecast, g, order, high) {
    const rows = [],
      radius = 2;
    const local = G.smooth(forecast, h.w, 2);
    const fields = ['built', 'gains', 'losses', 'eligible', 'water', 'crop', 'tree', 'open', 'bare', 'valid'];
    const candidates = order
      .slice(0, period(order.length))
      .sort((a, b) => local[b] + 0.26 * forecast[b] - (local[a] + 0.26 * forecast[a]));
    const gap = Math.max(5.6, h.w * 0.175);
    for (const i of candidates) {
      const x = i % h.w,
        y = Math.floor(i / h.w);
      if (rows.some((a) => Math.hypot(a.x - x, a.y - y) < gap)) continue;
      const keys = [];
      for (let v = Math.max(0, y - radius); v <= Math.min(h.w - 1, y + radius); v++) {
        for (let u = Math.max(0, x - radius); u <= Math.min(h.w - 1, x + radius); u++) keys.push(v * h.w + u);
      }
      const stats = Object.fromEntries(
        fields.map((k) => [k, keys.reduce((s, j) => s + h.F[k][j], 0) / keys.length]),
      );
      if (
        stats.valid < 0.78 ||
        stats.water > 0.57 ||
        stats.built + stats.gains < 0.016 ||
        !keys.some((j) => high[j])
      )
        continue;
      const a = x + 0.5 - h.w / 2,
        b = y + 0.5 - h.w / 2;
      const [lon, lat] = C.point(g, (x + 0.5) * G.side, (y + 0.5) * G.side);
      const dist = Math.hypot(a, b) * G.scale;
      const neighbors = keys.filter((j) => high[j]).length;
      const area = keys.length * G.scale ** 2;
      rows.push({
        x,
        y,
        i,
        lat,
        lon,
        distance: round(dist),
        name: dist < 0.4 ? 'Near center' : compass[bearing(a, b)],
        area,
        neighbors,
        stats,
        rank: rows.length + 1,
      });
      if (rows.length === 3) break;
    }
    return rows;
  }
  function history(frames) {
    const counts = Array(frames.length).fill(0),
      coverage = counts.slice();
    let valid = 0,
      newBuilt = 0,
      lost = 0;
    const n = frames[0].length,
      diff = new Uint8Array(n);
    for (let j = 0; j < n; j++) {
      let ok = true;
      for (let i = 0; i < frames.length; i++) {
        if (G.valid(frames[i][j])) coverage[i]++;
        else ok = false;
      }
      if (!ok) continue;
      valid++;
      for (let i = 0; i < frames.length; i++) counts[i] += frames[i][j] === 7;
      const was = (frames[0][j] === 7) + (frames[1][j] === 7),
        now = (frames[7][j] === 7) + (frames[8][j] === 7);
      if (was === 0 && now === 2) {
        newBuilt++;
        diff[j] = 1;
      }
      if (was === 2 && now === 0) {
        lost++;
        diff[j] = 2;
      }
    }
    return { counts, coverage: coverage.map((a) => a / n), valid, fraction: valid / n, newBuilt, lost, diff };
  }
  function review(h, o, values) {
    const metric = G.check(h, o, values);
    const ordered = G.rank(
      values,
      h.mask.map((m, i) => (m && o.seen[i] >= 0.95 * h.F.eligible[i] ? 1 : 0)),
    );
    const found = new Uint8Array(h.l);
    for (const i of ordered.slice(0, metric.k)) found[i] = 1;
    const actual = new Uint8Array(h.l);
    for (const i of ordered) if (o.y[i]) actual[i] = o.y[i] * G.samples;
    return { metric, found, actual, actualSamples: o.actual };
  }

  function report(series, model) {
    const { grid: g, layers: a, years, tiles } = series;
    if (
      a.length !== 9 ||
      years.length !== 9 ||
      years.some((v, j) => v !== 2017 + j) ||
      a.some((x) => x.length !== g.n ** 2)
    )
      throw Error('This time series is incomplete.');
    const timeline = history(a);
    if (Math.min(...timeline.coverage) < 0.32 || timeline.fraction < 0.45)
      throw Error('Too few comparable annual samples. Move the pin onto land or try a wider view.');
    const back = G.features(a.slice(2, 6)),
      seen = G.outcomes(back, a.slice(7, 9));
    const test = review(back, seen, G.score(back, model));
    test.momentum = G.check(back, seen, G.baseline(back)).capture;
    test.edge = G.check(back, seen, G.baseline(back, 'edge')).capture;
    const h = G.features(a.slice(5, 9)),
      values = G.score(h, model),
      order = G.rank(values, h.mask);
    const n = h.n,
      w = h.w,
      high = new Uint8Array(h.l);
    for (const [i, id] of order.slice(0, period(order.length)).entries())
      high[id] = 255 - Math.round((i * 124) / period(order.length));
    const growth = sum(h.F.gains) * G.samples,
      lost = sum(h.F.losses) * G.samples;
    const current = sum(h.F.built) * G.samples;
    const older = G.features([a[2], a[3], a[4], a[5]]);
    const earlier = sum(older.F.gains) * G.samples;
    const areaRatio = h.l / 4096;
    const limit = Math.max(24, 32 * areaRatio);
    const quiet = order.length < 32 || growth < limit || current < Math.max(50, 150 * areaRatio);
    const sites = quiet ? [] : candidates(h, values, g, order, high);
    const weak = test.metric.total < 50 || test.metric.cells < 100;
    const caution =
      weak || test.metric.capture < 0.15 || test.metric.capture < test.momentum || timeline.fraction < 0.9;
    let warning = '';
    if (!sites.length)
      warning =
        order.length < 32
          ? 'Too little comparable open land to rank.'
          : 'The maps show too little persistent expansion to pick a growth area.';
    else if (weak) warning = 'Too few later changes here for a strong historical check.';
    else if (test.metric.capture < 0.1)
      warning = 'This local test did worse than a random 10% selection on average.';
    else if (test.metric.capture < test.momentum)
      warning = 'Following recent growth alone did better than the AI in this local test.';
    else if (test.metric.capture < 0.15)
      warning = 'The local test showed little improvement over picking at random.';
    else if (timeline.fraction < 0.9)
      warning = 'Some years have patchy coverage. Clear samples may miss part of the trend.';
    const recent = direction(h.F.gains, w),
      outlook = direction(values, w);
    const scoreBins = new Uint8Array(h.l);
    order.forEach((idx, k) => (scoreBins[idx] = Math.max(1, Math.ceil(100 * (1 - k / order.length)))));
    return {
      grid: g,
      years,
      tiles,
      n,
      w,
      timeline,
      test,
      sites,
      warning,
      caution,
      eligibleCells: order.length,
      high: sites.length ? high : new Uint8Array(h.l),
      rank: sites.length ? scoreBins : new Uint8Array(h.l),
      eligible: h.eligible,
      change: h.change,
      recent,
      outlook,
      growth,
      lost,
      current,
      earlier,
      recentValid: sum(h.F.valid) * G.samples,
      earlierValid: sum(older.F.valid) * G.samples,
      built: h.F.built,
      gain: h.F.gains,
      open: h.F.eligible,
      water: h.F.water,
    };
  }
  const api = { report, direction, bearing, compass };
  if (typeof module !== 'undefined') module.exports = api;
  else root.OutlookCore = api;
})(typeof self !== 'undefined' ? self : globalThis);
