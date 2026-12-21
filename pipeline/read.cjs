// Replay acquisition of one specific observation onto its immutable 10 m grid.
// Usage: node pipeline/read.cjs berlin 2019-04-19 /tmp/scene.raw
const path = require('node:path'),
  fs = require('node:fs');
const Earth = require('../docs/earth.js');
const [key, date, dest] = process.argv.slice(2);
if (!['berlin', 'austin', 'hk', 'norman', 'vegas', 'phoenix'].includes(key) || !dest)
  throw Error('Supply study, date and output file');
const { grid, frames } = require('../docs/data/' + key + '/frames.json');
const record = frames.find((f) => f.date === date);
if (!record) throw Error('Date not in manifest');
(async () => {
  const f = await Earth.item(record.id);
  const quality = await Earth.quality(f, grid);
  const { data } = await Earth.capture({ f, ...quality }, grid);
  fs.writeFileSync(dest, data, { flag: 'wx' });
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
