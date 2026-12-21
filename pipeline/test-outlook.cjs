/* Run only after fitting is complete. Measure every selected city, including
 * difficult cases. No test results are used to tune the model. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const B = require('./outlook-bridge.cjs'),
  G = require('../docs/growth.js');
const model = require('../docs/growth-model.json'),
  splits = require('./outlook-cities.json');
const root = process.argv[2],
  expected = JSON.parse(fs.readFileSync(path.join(root, 'validation-predictions.json')));
let worst = 0,
  count = 0;
for (const [name] of splits.validation) {
  const { h, o } = B.windows(B.read(root, 'validation', name), 'validation'),
    pred = G.score(h, model);
  const ref = expected[name];
  let j = 0;
  for (let i = 0; i < h.l; i++)
    if (h.mask[i] && o.seen[i] >= h.F.eligible[i] * 0.95) worst = Math.max(worst, Math.abs(pred[i] - ref[j++]));
  assert.equal(j, ref.length);
  count += j;
}
console.log('Parity against scikit-learn', count, 'cells, max error', worst);
assert(worst < 2e-6);
const held = splits.test.map(([city, lat, lon]) => {
  const { h, o } = B.windows(B.read(root, 'test', city), 'test');
  const record = G.check(h, o, G.score(h, model));
  const edge = G.check(h, o, G.baseline(h, 'edge'));
  const momentum = G.check(h, o, G.baseline(h));
  return { city, lat, lon, ...record, edge: edge.capture, momentum: momentum.capture };
});
const eligible = held.filter((c) => c.total > 0);
function summarize(key) {
  const values = eligible.map((row) => row[key]);
  return {
    mean: values.reduce((a, b) => a + b, 0) / values.length,
    pooled: eligible.reduce((a, b) => a + b[key] * b.total, 0) / eligible.reduce((a, b) => a + b.total, 0),
  };
}
const report = {
  model: 'Growth ranker 1',
  units: 'sampled locations classified as built in both target maps',
  target: [2024, 2025],
  inputs: [2019, 2020, 2021, 2022],
  fields: G.featuresList.length,
  training: model.training,
  parity: { n: count, maxAbs: worst },
  heldout: splits.test.length,
  nonempty: eligible.length,
  score: summarize('capture'),
  edge: summarize('edge'),
  momentum: summarize('momentum'),
  beatMomentum: eligible.filter((c) => c.capture > c.momentum).length,
  beatsBoth: eligible.filter((c) => c.capture > Math.max(c.edge, c.momentum)).length,
  cities: held,
};
console.log(
  'Held out',
  report.heldout,
  report.score,
  report.edge,
  report.momentum,
  report.beatMomentum,
  report.beatsBoth,
);
for (const r of held)
  console.log(
    r.city,
    r.total,
    r.hits,
    ...['capture', 'edge', 'momentum'].map((key) => (100 * r[key]).toFixed(1)),
  );
fs.writeFileSync(path.join(__dirname, '../docs/growth-test.json'), JSON.stringify(report, null, 1) + '\n');
