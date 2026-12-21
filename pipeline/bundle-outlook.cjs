// Bundle a few exact pins for cold starts, demos and offline checks.
// All other locations load the same public source files in the browser.
const { read } = require('./outlook-bridge.cjs'),
  fs = require('node:fs'),
  path = require('node:path');
const places = require('./outlook-cities.json');
const base = path.join(__dirname, '../docs/data/outlook');
fs.mkdirSync(base, { recursive: true });
const refs = {
  nyc: 'Manhattan',
  austin: 'Austin',
  phoenix: 'West Valley',
  vegas: 'Las Vegas',
  berlin: 'Grunheide',
  hk: 'Hong Kong',
  norman: 'Norman',
  ou: 'OU',
  okc: 'Oklahoma City',
  tulsa: 'Tulsa',
  london: 'London',
  tokyo: 'Tokyo',
  sydney: 'Sydney',
  nairobi: 'Nairobi',
};
const records = {};
for (const [id, name] of Object.entries(refs)) {
  const split = Object.keys(places).find((k) => places[k].some((p) => p[0] === name));
  const { grid, years, tiles, issues, frames } = read(process.argv[2], split, name);
  if (issues.length) throw Error('Incomplete series ' + name);
  records[id] = { grid, years, tiles, name };
  const layers = frames.map((a) => {
    const runs = [];
    for (let i = 0, j; i < a.length; i = j) {
      j = i + 1;
      while (j < a.length && a[j] === a[i]) j++;
      if (a[i] > 15) throw Error('Unexpected land-cover code');
      runs.push(16 * (j - i) + a[i]);
    }
    return runs;
  });
  const pack = { format: 'rle-classes-v1', n: grid.n, layers };
  require('../docs/cover.js')
    .samples(pack, grid)
    .forEach((a, i) => {
      if (!Buffer.from(a).equals(frames[i])) throw Error('Round-trip changed samples.');
    });
  fs.writeFileSync(path.join(base, id + '.json'), JSON.stringify(pack) + '\n');
}
fs.writeFileSync(path.join(base, 'index.json'), JSON.stringify(records) + '\n');
