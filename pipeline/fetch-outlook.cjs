// node pipeline/fetch-outlook.cjs /tmp/argus-growth [train validation test checks]
const fs = require('node:fs'),
  path = require('node:path'),
  z = require('node:zlib');
const Cover = require('../docs/cover.js'),
  cities = require('./outlook-cities.json');
const [root, ...groups] = process.argv.slice(2);
if (!root) throw Error('Choose a destination outside the web root.');
const targets = (groups.length ? groups : Object.keys(cities)).flatMap((k) => cities[k].map((t) => [k, ...t]));
(async () => {
  let cursor = 0;
  async function lane() {
    while (cursor < targets.length) {
      const [split, name, lat, lon] = targets[cursor++];
      const pathBase = path.resolve(root, split, name);
      fs.mkdirSync(path.dirname(pathBase), { recursive: true });
      if (fs.existsSync(pathBase + '.gz')) continue;
      const t = Date.now();
      const { layers, ...meta } = await Cover.load(Cover.gridAt(lon, lat), { concurrency: 3 });
      const valid = layers.map((a) => a.reduce((s, v) => s + (v !== 0 && v !== 10), 0));
      fs.writeFileSync(pathBase + '.json', JSON.stringify({ ...meta, valid }, null, 1));
      if (layers.some((a) => a.some(Boolean)))
        fs.writeFileSync(pathBase + '.gz', z.gzipSync(Buffer.concat(layers), { level: 5 }));
      console.log(
        split,
        name,
        's',
        ((Date.now() - t) / 1e3).toFixed(1),
        meta.tiles.join('+'),
        'issues',
        meta.issues.length,
        'valid',
        Math.round((100 * Math.min(...valid)) / layers[0].length),
        'MB',
        (meta.total / 1e6).toFixed(1),
      );
    }
  }
  await Promise.all([lane(), lane()]);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
