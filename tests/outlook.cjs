/* Offline checks of real public samples, the shared estimator and map alignment.
 * node --test tests/outlook.cjs
 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../docs/cover.js');
const G = require('../docs/growth.js');
const O = require('../docs/outlook-core.js');
const P = require('../docs/permits.js');
const model = require('../docs/growth-model.json');
const results = require('../docs/growth-test.json');
const splits = require('../pipeline/outlook-cities.json');
const samples = require('../docs/data/outlook/index.json');
const sampleDir = path.join(__dirname, '../docs/data/outlook');
function read(key) {
  const meta = samples[key];
  return {
    ...meta,
    layers: C.samples(JSON.parse(fs.readFileSync(path.join(sampleDir, key + '.json'))), meta.grid),
  };
}
function synthetic(value = 11) {
  const grid = C.gridAt(-97.5, 35.3, 256);
  return {
    grid,
    years: [...C.years],
    tiles: ['14S'],
    layers: C.years.map(() => new Uint8Array(grid.n ** 2).fill(value)),
  };
}
test('projected overlay round-trips across the equator, Greenwich, southern hemisphere, high latitudes and the date line', () => {
  for (const [lat, lon] of [
    [0, 0],
    [-33.87, 151.21],
    [59.91, 10.75],
    [78.2, 15.6],
    [35.2, -97.5],
    [2, 179.999],
    [-3, -179.999],
  ]) {
    for (const n of [256, 512, 1024]) {
      const grid = C.gridAt(lon, lat, n);
      for (const xy of [
        [0, 0],
        [n, n],
        [n / 2, n / 2],
        [17.5, 126.5],
      ]) {
        const [x, y] = C.indices(grid, ...C.point(grid, ...xy));
        assert(Math.abs(x - xy[0]) < 1e-6 && Math.abs(y - xy[1]) < 1e-6);
      }
    }
  }
  assert.deepEqual(
    C.mapping(C.gridAt(0, 0, 256))
      .parts.map((p) => p.name)
      .sort(),
    ['30M', '30N', '31M', '31N'],
  );
  assert.equal(C.zone(5.3, 60.4), '32V');
  assert.equal(C.zone(15.62, 78.2), '33X');
  assert.equal(C.zone(-179.98, -16), '01L');
  assert.equal(C.zone(-80.99, -80.01), null);
  for (const args of [
    [1, 85],
    [1, 1, 1],
    [181, 1],
    [1, Infinity],
    [NaN, 1],
  ])
    assert.throws(() => C.gridAt(...args));
});
test('decoder honors TIFF clear codes, repeated phrases, and bounded output', () => {
  function stream(...codes) {
    let bits = codes.map((c) => c.toString(2).padStart(9, '0')).join('');
    return new Uint8Array(
      bits
        .padEnd(Math.ceil(bits.length / 8) * 8, '0')
        .match(/.{8}/g)
        .map((v) => parseInt(v, 2)),
    );
  }
  assert.deepEqual([...C.decode(stream(256, 7, 1, 258, 256, 2, 258, 257), 7)], [7, 1, 7, 1, 2, 2, 2]);
  assert.throws(() => C.decode(stream(256, 7, 1, 258), 3));
  assert.throws(() => C.decode(stream(256, 7, 257), 3));
  assert.throws(() => C.decode(stream(256, 501), 10));
  assert.throws(() => C.parse(new ArrayBuffer(20)));
});
test('source failures never download the full global TIFF or score invented land', async () => {
  const saved = globalThis.fetch;
  let requests = 0;
  try {
    globalThis.fetch = async (url, init) => {
      requests++;
      assert(url.startsWith(C.host));
      assert.match(init.headers.Range, /^bytes=0-16383$/);
      return new Response(null, { status: 404 });
    };
    const series = await C.load(C.gridAt(-97.5, 35.3, 256));
    assert.equal(requests, 9);
    assert.equal(series.issues.length, 9);
    assert.throws(() => O.report(series, model), /Too few/);
  } finally {
    globalThis.fetch = saved;
  }
});
test('quiet areas with no stable changes withhold the picks, including sea or fully built blocks', () => {
  for (const value of [1, 2, 7, 11]) {
    const r = O.report(synthetic(value), model);
    assert.equal(r.sites.length, 0);
    assert(r.warning);
    assert.equal(r.test.metric.capture, null);
    assert(!r.rank.some(Boolean));
    assert(!r.high.some(Boolean));
  }
  assert.throws(() => O.report(synthetic(10), model), /Too few/);
  const bad = synthetic();
  bad.years[3] = 2025;
  assert.throws(() => O.report(bad, model), /incomplete/);
});
test('two years of agreement required, unknowns masked and the target does not feed the ranking', () => {
  const s = synthetic(),
    [a, b, c, d, e, f] = s.layers;
  c[0] = 7;
  d[0] = 7;
  d[1] = 7;
  a[2] = 1;
  c[3] = 0;
  d[4] = 4;
  const h = G.features([a, b, c, d]),
    prior = G.score(h, model);
  assert.deepEqual([...h.change.slice(0, 5)], [1, 0, 0, 0, 0]);
  assert.deepEqual([...h.eligible.slice(0, 5)], [0, 0, 1, 0, 0]);
  e[8] = f[8] = e[9] = 7;
  const o = G.outcomes(h, [e, f]);
  assert.deepEqual([...o.actual.slice(8, 10)], [1, 0]);
  assert.deepEqual(G.score(h, model), prior);
  assert.throws(() => G.score(h, { ...model, fields: ['missing'] }));
  const t = read('norman');
  const back = O.report(t, model).test;
  t.layers[6].fill(0);
  t.layers[7].fill(11);
  t.layers[8].fill(11);
  const hh = G.features(t.layers.slice(2, 6));
  const ranked = G.rank(G.score(hh, model), hh.mask);
  assert.equal(ranked.length, back.metric.cells);
  assert(ranked.slice(0, back.metric.k).every((i) => back.found[i]));
});
test('published model and split integrity, test cities have no overlapping training squares', () => {
  assert.deepEqual(G.featuresList, model.fields);
  assert.equal(model.fields.length, 60);
  assert.equal(model.trees.length, 125);
  assert.equal(splits.train.length, 55);
  assert.equal(splits.validation.length, 12);
  assert.equal(splits.test.length, 24);
  const samples = ['train', 'validation', 'test'].flatMap((k) => splits[k]);
  for (const [i, [a, lat, lon]] of samples.entries()) {
    for (const [b, y, x] of samples.slice(i + 1)) {
      assert.notEqual(a, b);
      assert(
        111 * Math.max(Math.abs(lat - y), Math.abs(lon - x) * Math.cos(((y + lat) * Math.PI) / 360)) > 20.5,
        a + ' and ' + b,
      );
    }
  }
  assert.equal(results.cities.length, 24);
  const average = results.cities.reduce((v, c) => v + c.hits / c.total, 0) / 24;
  assert(Math.abs(average - results.score.mean) < 1e-9);
  assert.equal(results.beatMomentum, 19);
  assert.equal(results.beatsBoth, 18);
});
test('all bundled city outlooks use their own pin, respect masks, and reproduce the published held-out rows', () => {
  let matches = 0;
  for (const key of Object.keys(samples)) {
    const series = read(key);
    const d = O.report(series, model),
      m = d.test.metric;
    assert.equal(d.timeline.counts.length, 9);
    assert(d.timeline.fraction > 0.92);
    assert.equal(
      d.test.found.reduce((a, b) => a + b),
      m.k,
    );
    assert.equal(
      d.test.actual.reduce((a, b) => a + b, 0),
      m.total,
    );
    assert.equal(d.high.filter(Boolean).length, d.sites.length ? Math.ceil(d.eligibleCells / 10) : 0);
    assert(d.sites.length <= 3);
    for (const s of d.sites) {
      assert(d.rank[s.i] >= 91);
      assert(d.high[s.i]);
      assert(d.water[s.i] <= 0.5);
      assert(d.open[s.i] >= 0.125);
      const [x, y] = C.indices(d.grid, s.lon, s.lat);
      assert.equal(Math.floor(x / 8), s.x);
      assert.equal(Math.floor(y / 8), s.y);
    }
    const saved = results.cities.find((c) => c.lat === d.grid.lat && c.lon === d.grid.lon);
    if (saved) {
      matches++;
      for (const name of ['hits', 'total', 'cells', 'k', 'capture']) assert.equal(m[name], saved[name]);
      assert.equal(d.test.momentum, saved.momentum);
      assert.equal(d.test.edge, saved.edge);
    }
    if (key === 'norman') {
      assert.equal(m.hits, 786);
      assert.equal(m.total, 2441);
      assert.equal(O.compass[d.recent.key], 'South');
      assert.equal(d.recent.name, 'Mixed');
      assert(d.recent.margin < 0.04);
    }
    if (key === 'tokyo') assert.match(d.warning, /Too few/);
    if (key === 'vegas') assert.match(d.warning, /did better/);
  }
  assert(matches >= 5);
});
test('permit checks use a citywide grouping, distinguish unavailable records, filter the square and count overlapping areas once', () => {
  const d = O.report(read('austin'), model),
    src = P.near(d.grid);
  assert.equal(src.name, 'Austin');
  assert.equal(P.near(samples.norman.grid), undefined);
  for (const p of P.sources) {
    const parsed = new URL(P.query(p));
    assert.equal(parsed.hostname, p.host);
    assert.equal(parsed.searchParams.get('$group'), 'yr,y,x');
    assert(!parsed.searchParams.get('$select').includes('address'));
  }
  const r = d.sites[0];
  d.sites.push({ ...r });
  const rows = [
    { year: 2026, count: 5, lat: r.lat, lon: r.lon },
    { year: 2026, count: 2, lat: 10, lon: -20 },
    { year: 2024, count: 7, lat: r.lat, lon: r.lon },
  ];
  const civic = P.summarize(d, src, rows);
  assert.deepEqual(civic.totals, [7, 0, 5]);
  assert.equal(civic.near2026, 5);
  assert.equal(civic.lead, null);
});

test('a close directional race is not presented as a clear leader', () => {
  const v = new Float32Array(64);
  v[2 * 8 + 5] = 51;
  v[5 * 8 + 5] = 49;
  const tied = O.direction(v, 8);
  assert.equal(tied.name, 'Mixed');
  assert.equal(O.compass[tied.key], 'Northeast');
  assert.equal(O.compass[tied.runner], 'Southeast');
  v[2 * 8 + 5] = 75;
  assert.equal(O.direction(v, 8).name, 'Northeast');
});
test('portable annual samples must have exactly nine valid run lists of the right size', () => {
  const grid = C.gridAt(-97.3, 35.3, 256);
  const item = { n: 256, format: 'rle-classes-v1', layers: C.years.map(() => [16 * 256 * 256 + 7]) };
  const decoded = C.samples(item, grid);
  assert.equal(decoded.length, 9);
  assert(decoded[3].every((v) => v === 7));
  for (const n of [0, -1, Infinity, 42.1, 16 * 256 * 256 + 16, 16 * 256 * 256 - 1]) {
    item.layers[2][0] = n;
    assert.throws(() => C.samples(item, grid));
  }
});
