/* The training process asks for a single split at a time. No coordinates,
 * names or labels from the held-out cities are used in model fitting. */
const fs = require('node:fs'),
  path = require('node:path'),
  z = require('node:zlib');
const G = require('../docs/growth.js'),
  cities = require('./outlook-cities.json');
function read(root, split, name) {
  const base = path.join(root, split, name);
  const meta = JSON.parse(fs.readFileSync(base + '.json'));
  if (meta.issues.length) throw Error('Incomplete imagery ' + name);
  const raw = z.gunzipSync(fs.readFileSync(base + '.gz'));
  const size = meta.grid.n ** 2;
  if (raw.length !== size * 9) throw Error('Wrong series size');
  const frames = meta.years.map((_, i) => raw.subarray(i * size, (i + 1) * size));
  return { ...meta, frames };
}
function windows(d, split) {
  // A two-year historical confirmation window, a two-year recent window,
  // one skipped year, then a two-year outcome ending three years later.
  const t = split === 'train' ? 0 : 2;
  const h = G.features(d.frames.slice(t, t + 4));
  const o = G.outcomes(h, d.frames.slice(t + 5, t + 7));
  return { h, o };
}
function main() {
  const [root, split] = process.argv.slice(2);
  for (const [name] of cities[split]) {
    const { h, o } = windows(read(root, split, name), split);
    const edge = G.baseline(h, 'edge'),
      momentum = G.baseline(h);
    const columns = [...G.featuresList.map((k) => h.F[k]), h.mask, o.y, o.seen, edge, momentum];
    const all = new Float32Array(columns.length * h.l);
    columns.forEach((v, j) => all.set(v, h.l * j));
    process.stdout.write(Buffer.from(all.buffer));
  }
}
module.exports = { read, windows };
if (require.main === module) main();
