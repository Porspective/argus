'use strict';
importScripts('vendor/proj4.js', 'cover.js?v=4', 'growth.js?v=4', 'outlook-core.js?v=4');
const tell = (text, ratio) => postMessage({ type: 'progress', text, ratio });
async function cached(grid) {
  const data = await fetch('data/outlook/index.json').then((r) => r.json());
  // Do not substitute the nearest city for the chosen address.
  const pair = Object.entries(data).find(
    ([, d]) =>
      d.grid.n === grid.n &&
      Math.abs(grid.lat - d.grid.lat) < 0.00000055 &&
      Math.abs(grid.lon - d.grid.lon) < 0.00000055,
  );
  if (!pair) return;
  const [key, meta] = pair;
  if (!/^[a-z]+$/.test(key)) return;
  const r = await fetch('data/outlook/' + key + '.json');
  if (!r.ok) throw Error();
  return { ...meta, layers: Cover.samples(await r.json(), grid), bundled: true };
}
self.onmessage = async ({ data }) => {
  try {
    const { lat, lon, n } = data;
    const grid = Cover.gridAt(lon, lat, n);
    const model = await fetch('growth-model.json?v=4').then((r) => r.json());
    tell('Reading nine years of land cover', 0.06);
    let series = n === 512 ? await cached(grid).catch(() => null) : null;
    if (!series)
      series = await Cover.load(grid, {
        progress: ({ done, busy, total }) => {
          tell(
            'Read ' + done + ' of ' + busy + ' map sections · ' + (total / 1e6).toFixed(1) + ' MB',
            0.09 + (0.74 * done) / busy,
          );
        },
      });
    if (series.issues?.length && series.layers.some((v) => !v.some(Boolean)))
      throw Error('Some annual maps are missing here. Try another location or retry the download.');
    tell('Testing the earlier forecast against 2024–25', 0.88);
    const report = OutlookCore.report(series, model);
    report.layers = series.layers;
    report.bundled = !!series.bundled;
    report.issues = series.issues || [];
    const buffers = new Set();
    function share(o) {
      if (ArrayBuffer.isView(o)) buffers.add(o.buffer);
      else if (o && typeof o === 'object') for (const v of Object.values(o)) share(v);
    }
    share(report);
    postMessage({ type: 'complete', report }, [...buffers]);
  } catch (e) {
    postMessage({ type: 'error', message: e?.message || 'The annual maps were unavailable.' });
  }
};
