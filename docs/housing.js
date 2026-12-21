/* County-wide Census BPS, strictly separate from the imagery/model pipeline.
 * Polygons are Census cartographic boundaries, not cadastral/legal boundaries.
 * Coordinates never go to a third party. One coarse regional file per request.
 */
(function (root) {
  'use strict';
  const periods = ['2023', '2024', '2025', '202410', '202510', '202610'];
  const base = 'https://www2.census.gov/econ/bps/County/';
  const key = ({ lat, lon }) => Math.floor(lon / 12) + '_' + Math.floor(lat / 8);
  function possible({ lat, lon }) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    return (
      (lat >= 24 && lat < 50 && lon >= -125 && lon <= -66) ||
      (lat >= 51 && lat <= 72 && (lon <= -129 || lon >= 170)) ||
      (lat >= 18 && lat <= 23 && lon >= -161 && lon <= -154)
    );
  }
  function inShape(geometry, p) {
    const y = p.lat * 1e5,
      x = p.lon * 1e5,
      k = Math.cos((p.lat * Math.PI) / 180);
    let found = false,
      edge2 = Infinity;
    for (const [box, rings] of geometry) {
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      let inside = false;
      // Ray crossing on the outer ring and every hole. Also measure the
      // projected distance to each edge so close boundary calls can abstain.
      for (const ring of rings) {
        let X = 0,
          Y = 0,
          ax = 0,
          ay = 0;
        for (let i = 0; i <= ring.length; i += 2) {
          if (i === ring.length) {
            X = ring[0];
            Y = ring[1];
          } else {
            X += ring[i];
            Y += ring[i + 1];
          }
          const bx = (X - x) * k,
            by = Y - y;
          if (i) {
            if (ay > 0 !== by > 0 && ax - (ay * (bx - ax)) / (by - ay) > 0) inside = !inside;
            const dx = bx - ax,
              dy = by - ay;
            const t = Math.max(0, Math.min(1, -(dx * ax + dy * ay) / (dx * dx + dy * dy || 1)));
            edge2 = Math.min(edge2, (ax + t * dx) ** 2 + (ay + t * dy) ** 2);
          }
          ax = bx;
          ay = by;
        }
      }
      if (inside) found = true;
    }
    return found ? (edge2 * 1.112 ** 2 < 250 ** 2 ? 'edge' : 'inside') : null;
  }
  function readPeriod(values, i) {
    if (values === null) return null;
    if (values.length !== 4 || !values.every((n) => Number.isInteger(n) && n >= 0))
      throw Error('Unexpected county data');
    const [single, twoToFour, fivePlus, reported] = values;
    const units = single + twoToFour + fivePlus;
    if (units < reported) throw Error('Inconsistent reported units');
    return { period: periods[i], units, single, twoToFour, fivePlus, reported, imputed: units - reported };
  }
  function summarize(fips, name, values) {
    const series = values.map(readPeriod);
    if (series.length !== 6 || !series[5] || !series[4]) return null;
    const [last, now] = series.slice(-2);
    const diff = now.units - last.units;
    const estimated = [last, now].some((row) => row.imputed > row.units * 0.25);
    const small = Math.min(now.units, last.units) < 30;
    const relative = estimated || small ? null : diff / last.units;
    return {
      fips,
      name,
      annual: series.slice(0, 3),
      janOct: series.slice(3),
      diff,
      estimated,
      small,
      relative,
      provider: base,
      scope:
        'US Census BPS. New privately owned housing units authorized across the county containing this pin. Includes imputed estimates. No implication of starts or completions. Separate from the model.',
    };
  }
  function locate(region, p) {
    let result;
    for (const [fips, [name, values, shape]] of Object.entries(region)) {
      const where = inShape(shape, p);
      if (!where) continue;
      if (result || where === 'edge') return { edge: true };
      result = { fips, name, values };
    }
    return result ? summarize(result.fips, result.name, result.values) : null;
  }
  const files = new Map();
  async function read(file) {
    if (files.has(file)) return files.get(file);
    const pending = (async () => {
      const ac = new AbortController(),
        timer = setTimeout(() => ac.abort(), 12000);
      try {
        const r = await fetch('data/housing/' + file + '.json?v=202610', {
          signal: ac.signal,
          referrerPolicy: 'no-referrer',
          credentials: 'omit',
        });
        if (!r.ok) throw Error('County file not available');
        return await r.json();
      } finally {
        clearTimeout(timer);
      }
    })();
    files.set(file, pending);
    if (files.size > 5) files.delete([...files.keys()].find((k) => k !== 'index'));
    try {
      return await pending;
    } catch (e) {
      if (files.get(file) === pending) files.delete(file);
      throw e;
    }
  }
  async function get(p) {
    if (!possible(p)) return null;
    const index = await read('index');
    if (index.periods.join() !== periods.join()) throw Error('Different BPS release');
    const tile = key(p);
    if (!index.tiles.includes(tile)) return null;
    return locate(await read(tile), p);
  }
  const api = { get, possible, key, inShape, locate, summarize };
  if (typeof module === 'object') module.exports = api;
  else root.CountyHousing = api;
})(globalThis);
