/* Georeferenced acquisition for ARGUS. Narrow, audited subset of Collection 1:
 * single-band little-endian tiled DEFLATE TIFFs, predictor 1 or 2, 8/16 bits.
 * Never falls back to downloading a whole 200 MB scene.
 */
(function (root) {
  'use strict';
  const project = typeof module !== 'undefined' ? require('./vendor/proj4.js') : root.proj4;
  const stac = 'https://earth-search.aws.element84.com/v1';
  const collection = 'sentinel-2-c1-l2a';
  const allowed =
    'https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/' + collection + '/';
  const bands = ['red', 'green', 'blue', 'nir'];
  const validId = /^S2[A-D]_T[0-9]{2}[A-Z]{3}_[0-9]{8}T[0-9]{6}_L2A$/;
  const requireGrid = (ok, message = 'Unexpected satellite grid. Try another place or year.') => {
    if (!ok) throw Error(message);
  };
  function projector(epsg) {
    const zone = epsg % 100;
    requireGrid([326, 327].includes(Math.floor(epsg / 100)) && zone >= 1 && zone <= 60);
    return project(
      'WGS84',
      '+proj=utm +zone=' +
        zone +
        (epsg >= 32700 ? ' +south' : '') +
        ' +datum=WGS84 +units=m +no_defs',
    );
  }
  function lonlat(grid, x, y) {
    return projector(grid.epsg).inverse([grid.west + 10 * x, grid.north - 10 * y]);
  }
  function xy(grid, lon, lat) {
    const [e, n] = projector(grid.epsg).forward([lon, lat]);
    return [(e - grid.west) / 10, (grid.north - n) / 10];
  }
  // App assets are small enough to retry a failed body as well as failed headers.
  // A missing file should surface immediately rather than loop on a permanent 404.
  async function asset(path, format = 'json') {
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 25000);
      let transient = true;
      try {
        const r = await fetch(path, {
          cache: attempt ? 'reload' : 'default',
          signal: ctl.signal,
          credentials: 'omit',
        });
        if (!r.ok) {
          transient = r.status >= 500 || [408, 429].includes(r.status);
          await r.body?.cancel();
          throw Error('Unavailable data file (' + r.status + ').');
        }
        if (format === 'blob') return await r.blob();
        if (format === 'wasm') return await r.arrayBuffer();
        return await r.json();
      } catch (error) {
        if (!transient || attempt === 2) throw error;
      } finally {
        clearTimeout(timer);
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  async function request(url, range, signal) {
    for (let i = 0; i < 3; i++) {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 20000),
          stop = () => ctl.abort();
        if (signal?.aborted) {
          clearTimeout(timer);
          throw Error('Cancelled');
        }
        signal?.addEventListener('abort', stop, { once: true });
        try {
          const r = await fetch(url, {
            signal: ctl.signal,
            headers: range ? { Range: 'bytes=' + range[0] + '-' + range[1] } : {},
            referrerPolicy: 'no-referrer',
            credentials: 'omit',
          });
          if (range && r.status !== 206) {
            await r.body?.cancel();
            throw Error('The image store did not return a usable pixel range (' + r.status + ').');
          }
          if (!r.ok) throw Error('The satellite catalog returned ' + r.status + '.');
          if (!range) return await r.json();
          const b = await r.arrayBuffer();
          if (b.byteLength !== range[1] - range[0] + 1) throw Error('Incomplete image range.');
          return b;
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', stop);
        }
      } catch (e) {
        if (signal?.aborted) throw Error('Cancelled');
        if (i === 2)
          throw Error(
            'Could not reach the public satellite archive. Check the connection or try a saved scan. ' +
              (e.message || ''),
          );
        await new Promise((r) => setTimeout(r, 450 * (i + 1)));
      }
    }
  }
  function header(buf) {
    const v = new DataView(buf),
      u16 = (i) => v.getUint16(i, true),
      u32 = (i) => v.getUint32(i, true);
    requireGrid(u16(0) === 0x4949 && u16(2) === 42);
    const dir = u32(4),
      tags = {};
    requireGrid(dir < buf.byteLength - 2 && u16(dir) < 200);
    for (let j = 0; j < u16(dir); j++) {
      const at = dir + 2 + j * 12,
        tag = u16(at),
        type = u16(at + 2),
        count = u32(at + 4);
      if (![256, 257, 258, 259, 277, 317, 322, 323, 324, 325].includes(tag)) continue;
      const size = type === 3 ? 2 : 4;
      const ptr = count * size <= 4 ? at + 8 : u32(at + 8);
      requireGrid(
        (type === 3 || type === 4) &&
          count > 0 &&
          count <= 4096 &&
          ptr + size * count <= buf.byteLength,
      );
      tags[tag] = Array.from({ length: count }, (_, k) => (size === 2 ? u16 : u32)(ptr + size * k));
    }
    const get = (k) => tags[k]?.[0];
    const t = {
      w: get(256),
      h: get(257),
      bits: get(258),
      pred: get(317) || 1,
      tw: get(322),
      th: get(323),
      off: tags[324],
      len: tags[325],
    };
    requireGrid(
      get(277) === 1 &&
        get(259) === 8 &&
        [1, 2].includes(t.pred) &&
        [8, 16].includes(t.bits) &&
        t.tw <= 1024 &&
        t.tw >= 128 &&
        t.th === t.tw &&
        t.off.length === Math.ceil(t.w / t.tw) * Math.ceil(t.h / t.th) &&
        t.off.length === t.len.length,
      'This capture uses an unsupported raster encoding. Try a different year.',
    );
    return t;
  }
  async function decompress(b, t) {
    const expected = (t.tw * t.th * t.bits) / 8;
    const stream = new Blob([b])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'))
      .getReader();
    const bytes = new Uint8Array(expected);
    let pos = 0;
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      if (pos + value.length > expected) {
        await stream.cancel();
        throw Error('Invalid compressed image block.');
      }
      bytes.set(value, pos);
      pos += value.length;
    }
    requireGrid(pos === expected);
    const a = t.bits === 16 ? new Uint16Array(bytes.buffer) : bytes;
    if (t.pred === 2)
      for (let y = 0; y < t.th; y++)
        for (let i = y * t.tw + 1; i < (y + 1) * t.tw; i++) a[i] += a[i - 1];
    return a;
  }
  async function raster(asset, grid, step, signal, progress) {
    const url = asset.href;
    requireGrid(url.startsWith(allowed) && !url.includes('..') && url.endsWith('.tif'));
    const [res, rx, left, ry, dy, top] = asset['proj:transform'];
    const x = (grid.west - left) / res,
      y = (top - grid.north) / res,
      w = grid.size / step;
    requireGrid(
      res === step * 10 &&
        rx === 0 &&
        ry === 0 &&
        dy === -res &&
        Number.isInteger(x) &&
        Number.isInteger(y),
    );
    const t = header(await request(url, [0, 16383], signal));
    requireGrid(x >= 0 && y >= 0 && x + w <= t.w && y + w <= t.h && t.bits === 16 / step);
    const out = new (step === 1 ? Uint16Array : Uint8Array)(w * w);
    for (let j = Math.floor(y / t.th); j * t.th < y + w; j++)
      for (let i = Math.floor(x / t.tw); i * t.tw < x + w; i++) {
        const k = j * Math.ceil(t.w / t.tw) + i,
          a = t.off[k],
          len = t.len[k];
        requireGrid(len > 0 && len <= 3200000);
        const block = await decompress(await request(url, [a, a + len - 1], signal), t);
        const u = Math.max(x, i * t.tw),
          v = Math.min(x + w, (i + 1) * t.tw);
        for (let yy = Math.max(y, j * t.th); yy < Math.min(y + w, (j + 1) * t.th); yy++) {
          const start = (yy - j * t.th) * t.tw + u - i * t.tw;
          out.set(block.subarray(start, start + v - u), (yy - y) * w + u - x);
        }
        progress?.(len);
      }
    return out;
  }
  function span(year, month, nMonths = 3) {
    const first = new Date(Date.UTC(year, month - 1, 1)),
      last = new Date(Date.UTC(year, month - 1 + nMonths, 1) - 1000);
    return [first, last].map((d) => d.toISOString().replace('.000Z', 'Z')).join('/');
  }
  async function search(lat, lon, year, month, signal) {
    const box = [lon - 0.00008, lat - 0.00008, lon + 0.00008, lat + 0.00008]
      .map((x) => x.toFixed(6))
      .join(',');
    const params = new URLSearchParams({
      bbox: box,
      collections: collection,
      datetime: span(year, month),
      limit: 100,
      fields:
        'id,properties.datetime,properties.eo:cloud_cover,properties.proj:epsg,properties.s2:nodata_pixel_percentage,-assets,-links,-geometry',
    });
    const hits = await request(stac + '/search?' + params, null, signal);
    return hits.features
      .filter((f) => validId.test(f.id))
      .map((f) => ({
        id: f.id,
        tile: f.id.split('_')[1],
        date: f.properties.datetime.slice(0, 10),
        cloud: f.properties['eo:cloud_cover'] ?? 100,
        gap: f.properties['s2:nodata_pixel_percentage'] || 0,
      }));
  }
  const source = (id) => stac + '/collections/' + collection + '/items/' + id;
  async function item(id, signal) {
    requireGrid(validId.test(id));
    const f = await request(source(id), null, signal);
    requireGrid(f.id === id && f.collection === collection);
    return f;
  }
  function makeGrid(f, lat, lon, size, snap = false) {
    const epsg = f.properties['proj:epsg'];
    const [x, y] = projector(epsg).forward([lon, lat]);
    const t = f.assets.red['proj:transform'];
    const left = t[2],
      top = t[5],
      w = f.assets.red['proj:shape'][1],
      h = f.assets.red['proj:shape'][0];
    const col = (x - left) / 10,
      row = (top - y) / 10;
    if (col < 0 || row < 0 || col >= w || row >= h) return null;
    const align = (v, max) =>
      Math.min(
        max - size,
        Math.max(0, snap ? Math.floor(v / size) * size : 2 * Math.round((v - size / 2) / 2)),
      );
    // Large scans align with storage blocks when the tile allows it. The
    // requested point stays within the central half. This saves five blocks
    // per band and date relative to an arbitrary centered 3 x 3 read.
    const coord = (v, max) =>
      size === 2048
        ? Math.max(0, Math.min(max - size, 1024 * Math.round((v - size / 2) / 1024)))
        : align(v, max);
    const offx = coord(col, w),
      offy = coord(row, h);
    if (
      !snap &&
      (Math.abs(col - offx - size / 2) > size * 0.28 ||
        Math.abs(row - offy - size / 2) > size * 0.28)
    )
      return null;
    return { size, west: left + offx * 10, north: top - offy * 10, epsg, tile: f.id.split('_')[1] };
  }
  async function quality(f, grid, signal) {
    requireGrid(f.properties['proj:epsg'] === grid.epsg && f.id.split('_')[1] === grid.tile);
    const q = await raster(f.assets.scl, grid, 2, signal);
    let good = 0;
    for (const val of q) if (val === 4 || val === 5 || val === 6) good++;
    return { q, ratio: good / q.length };
  }
  // Quality masks are read on the actual ground window. Scene-wide cloud
  // percentage only orders the candidates and never substitutes for this test.
  async function select({
    lat,
    lon,
    years,
    month,
    size = 768,
    snap = false,
    signal,
    notify = () => {},
    tries = 9,
    min = 0.65,
    ideal = 0.97,
    recent = false,
  }) {
    requireGrid(
      Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        lat >= -79 &&
        lat <= 83 &&
        Math.abs(lon) < 179.9,
      'Use a land location between 79° S and 83° N, away from the date line.',
    );
    requireGrid(
      years.length >= 2 &&
        years.length <= 4 &&
        years.every(
          (y, i) =>
            Number.isInteger(y) &&
            y >= 2019 &&
            y <= new Date().getUTCFullYear() &&
            (i === 0 || y > years[i - 1]),
        ),
      'Choose two different years in time order.',
    );
    requireGrid([1, 4, 7, 10].includes(month) && [512, 640, 768, 896, 1024, 2048].includes(size));
    notify('Searching the Sentinel-2 archive');
    const lists = await Promise.all(years.map((y) => search(lat, lon, y, month, signal)));
    const tiles = Array.from(new Set(lists[0].map((f) => f.tile))).filter((t) =>
      lists.every((l) => l.some((f) => f.tile === t)),
    );
    if (!tiles.length)
      throw Error(
        'No common Sentinel-2 tile in those seasons. Try another quarter, year or nearby location.',
      );
    const rank = (f) => f.cloud + 0.35 * f.gap;
    const best = (t) =>
      lists.reduce((s, l) => s + Math.min(...l.filter((f) => f.tile === t).map(rank)), 0);
    tiles.sort((a, b) => best(a) - best(b));
    let winner = null;
    for (const tile of tiles.slice(0, 3)) {
      const candidates = lists.map((l) => {
        const list = l.filter((f) => f.tile === tile);
        const clearest = list.slice().sort((a, b) => rank(a) - rank(b));
        if (!recent) return clearest.slice(0, tries);
        const latest = list.sort((a, b) => b.date.localeCompare(a.date));
        return [...new Set([...latest.slice(0, tries), ...clearest.slice(0, 2)])];
      });
      const grid = makeGrid(await item(candidates[0][0].id, signal), lat, lon, size, snap);
      if (!grid) continue;
      const sets = await Promise.all(
        candidates.map(async (list, index) => {
          let pick = null;
          for (let i = 0; i < list.length; i++) {
            const f = await item(list[i].id, signal);
            notify('Checking ' + years[index] + ' clouds · pass ' + (i + 1));
            const { q, ratio } = await quality(f, grid, signal);
            if (!pick || pick.ratio < ratio) pick = { f, q, ratio };
            if (ratio >= ideal) break;
          }
          return pick;
        }),
      );
      let common = 0;
      for (let i = 0; i < sets[0].q.length; i++)
        if (sets.every((p) => p.q[i] >= 4 && p.q[i] <= 6)) common++;
      const coverage = common / sets[0].q.length;
      if (!winner || coverage > winner.coverage) winner = { grid, sets, coverage };
      if (coverage > Math.max(min, 0.85)) break;
    }
    if (!winner || winner.coverage < min)
      throw Error(
        'Too little clear overlap to compare. Try a different quarter or a nearby point.',
      );
    return winner;
  }
  async function capture(pick, grid, signal, progress) {
    const { f, q } = pick,
      n = grid.size ** 2;
    const out = new Uint8Array(5 * n);
    const metadata = {
      id: f.id,
      date: f.properties.datetime.slice(0, 10),
      utc: f.properties.datetime,
      cloud: f.properties['eo:cloud_cover'],
      clear: pick.ratio,
      source: source(f.id),
    };
    await Promise.all(
      bands.map(async (b, k) => {
        const asset = f.assets[b],
          m = asset['raster:bands'][0];
        requireGrid(Number.isFinite(m.scale) && Number.isFinite(m.offset));
        const data = await raster(asset, grid, 1, signal, progress);
        for (let i = 0; i < n; i++) {
          out[k * n + i] = Math.min(
            255,
            Math.max(0, Math.round((data[i] * m.scale + m.offset) * 400)),
          );
          if (!data[i]) out[4 * n + i] = 1;
        }
      }),
    );
    for (let i = 0; i < n; i++) {
      const x = i % grid.size,
        y = (i / grid.size) | 0,
        c = q[(y >> 1) * (grid.size >> 1) + (x >> 1)];
      out[4 * n + i] = out[4 * n + i] ? 0 : c;
    }
    return { data: out, meta: metadata };
  }
  const api = {
    asset,
    projector,
    xy,
    lonlat,
    search,
    source,
    item,
    quality,
    span,
    select,
    capture,
    makeGrid,
    header,
    raster,
    validId,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Earth = api;
})(globalThis);
