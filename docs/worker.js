'use strict';
importScripts('vendor/proj4.js', 'earth.js', 'engine.js', 'analyze.js', 'field.js');
const tell = (text) => postMessage({ event: 'progress', text });
async function json(path) {
  const r = await fetch(path);
  if (!r.ok) throw Error('Could not load ' + path);
  return r.json();
}
async function modelLoad() {
  const model = await json('model.json');
  let wasm;
  try {
    const r = await fetch('trees.wasm');
    if (r.ok) wasm = (await WebAssembly.instantiate(await r.arrayBuffer())).instance.exports;
  } catch (e) {
    /* Same tree interpreter in environments that disable WebAssembly. */
  }
  return { wasm, model };
}
async function getPair(config) {
  let grid, sets;
  if (config.ids) {
    const { ids, lat, lon, size, snap } = config;
    const captures = await Promise.all(ids.map((id) => Earth.item(id)));
    grid = Earth.makeGrid(captures[0], lat, lon, size, snap);
    if (!grid) throw Error('This shared scan does not match a supported grid.');
    if (captures[0].properties.datetime >= captures[1].properties.datetime)
      throw Error('Choose two different dates.');
    sets = await Promise.all(captures.map(async (f) => ({ f, ...(await Earth.quality(f, grid)) })));
  } else {
    ({ grid, sets } = await Earth.select({ ...config, tries: 7, ideal: 0.94, notify: tell }));
  }
  const frames = [];
  let bytes = 0;
  for (const p of sets) {
    const d = p.f.properties.datetime.slice(0, 10);
    const update = (len) => {
      bytes += len;
      tell('Reading ' + d + ' · ' + (bytes / 1e6).toFixed(1) + ' MB');
    };
    update(0);
    frames.push(await Earth.capture(p, grid, null, update));
  }
  return { grid, frames };
}
async function doWork({ data: job }) {
  try {
    if (job.kind === 'extra') {
      const { grid, lat, lon, year, month } = job;
      tell('Finding another clear view in ' + year);
      const list = (await Earth.search(lat, lon, year, month))
        .filter((t) => t.tile === grid.tile)
        .sort((a, b) => a.cloud - b.cloud);
      let best = null;
      for (const c of list.slice(0, 7)) {
        const f = await Earth.item(c.id);
        const q = await Earth.quality(f, grid);
        if (!best || q.ratio > best.ratio) best = { f, ...q };
        if (q.ratio > 0.94) break;
      }
      if (!best || best.ratio < 0.65)
        throw Error('No suitable capture for this year in that quarter. The original pair is still here.');
      let bytes = 0;
      const frame = await Earth.capture(best, grid, null, (n) => {
        bytes += n;
        tell('Reading ' + year + ' · ' + (bytes / 1e6).toFixed(1) + ' MB');
      });
      postMessage({ event: 'extra', frame }, [frame.data.buffer]);
      return;
    }
    const [{ model, wasm }, pair] = await Promise.all([
      modelLoad(),
      job.kind === 'scan' ? getPair(job.config) : Promise.resolve(job.pair),
    ]);
    const { grid, frames } = pair;
    const [first, last] = frames;
    const res = Analyze.scan(first.data, last.data, grid.size, grid.size, model, wasm, (p) =>
      tell('Measuring changes · ' + Math.round(p * 100) + '%'),
    );
    const { bytes, meta } = Field.encode(res, model);
    postMessage({ event: 'complete', grid, frames, bytes, meta, accelerated: !!wasm }, [
      bytes.buffer,
      ...frames.map((f) => f.data.buffer),
    ]);
  } catch (err) {
    postMessage({ event: 'fail', text: err.message || 'The scan could not complete. Please try again.' });
  }
}
self.onmessage = doWork;
