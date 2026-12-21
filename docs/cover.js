/* Global IO / Esri / Microsoft annual land cover. Read just the tiles
 * intersecting a north-up square. This is separate from the Sentinel-2
 * change model. A categorical overview is a sample, not 10 m inventory. */
(function (root) {
  'use strict';
  const proj = typeof module !== 'undefined' ? require('./vendor/proj4.js') : root.proj4;
  const host = 'https://io-10m-annual-lulc.s3.us-west-2.amazonaws.com/';
  const years = Array.from({ length: 9 }, (_, i) => 2017 + i);
  const bands = 'CDEFGHJKLMNPQRSTUVWX';
  const R = 6378137,
    rad = Math.PI / 180;
  const requireOk = (test, reason = 'Unsupported annual land-cover data.') => {
    if (!test) throw Error(reason);
  };
  const wrap = (x) => (x > 180 ? x - 360 : x < -180 ? x + 360 : x);
  function zone(lon, lat) {
    if (!(lat >= -80 && lat < 84 && lon >= -180 && lon <= 180)) return null;
    let z = Math.min(60, Math.floor((lon + 180) / 6) + 1);
    // UTM exceptions in Norway and Svalbard
    if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) z = 32;
    if (lat >= 72 && lon >= 0 && lon < 42) z = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;
    return String(z).padStart(2, '0') + bands[Math.min(19, Math.floor((lat + 80) / 8))];
  }
  function gridAt(lon, lat, n = 512) {
    requireOk(
      [256, 512, 1024].includes(n) &&
        Number.isFinite(lon) &&
        Number.isFinite(lat) &&
        Math.abs(lon) <= 180 &&
        lat >= -80 &&
        lat < 84,
      'Pick a place between 80° S and 84° N.',
    );
    const step = 40 / Math.cos(lat * rad) / R,
      c = Math.asinh(Math.tan(lat * rad));
    const long = (x) => lon + ((x - n / 2) * step) / rad;
    const lati = (y) => Math.atan(Math.sinh(c - (y - n / 2) * step)) / rad;
    const g = { lon, lat, n, west: long(0), east: long(n), north: lati(0), south: lati(n) };
    return g;
  }
  function point(g, x, y) {
    const mx = g.west + ((g.east - g.west) * x) / g.n;
    const v = Math.asinh(Math.tan(g.lat * rad)) + ((g.n / 2 - y) * (g.east - g.west) * rad) / g.n;
    return [wrap(mx), Math.atan(Math.sinh(v)) / rad];
  }
  function indices(g, lon, lat) {
    return [
      (wrap(lon - g.lon) / (g.east - g.west) + 0.5) * g.n,
      (0.5 +
        (Math.asinh(Math.tan(g.lat * rad)) - Math.asinh(Math.tan(lat * rad))) / ((g.east - g.west) * rad)) *
        g.n,
    ];
  }
  // Each row is partitioned into actual MGRS zones, including across the equator.
  // Interpolate the UTM transform in 16-pixel spans. It is re-anchored every row.
  function mapping(g) {
    const n = g.n,
      byZone = new Map();
    const lons = Array.from({ length: n }, (_, x) => point(g, x + 0.5, 0)[0]);
    const easting = new Float64Array(n * n),
      northing = new Float64Array(n * n);
    for (let y = 0; y < n; y++) {
      const lat = point(g, 0, y + 0.5)[1];
      let x = 0;
      while (x < n) {
        const name = zone(lons[x], lat);
        let to = x;
        while (to + 1 < n && zone(lons[to + 1], lat) === name) to++;
        if (!name) {
          x = to + 1;
          continue;
        }
        if (!byZone.has(name)) {
          const z = Number(name.slice(0, 2)),
            south = name[2] < 'N';
          const project = proj(
            'WGS84',
            '+proj=utm +zone=' + z + (south ? ' +south' : '') + ' +datum=WGS84 +units=m +no_defs',
          );
          byZone.set(name, { name, project, epsg: (south ? 32700 : 32600) + z, runs: [] });
        }
        const part = byZone.get(name);
        part.runs.push([y * n + x, y * n + to + 1]);
        while (x <= to) {
          const b = Math.min(to, x + 15),
            a = x;
          const [e, p] = part.project.forward([lons[a], lat]),
            [f, q] = part.project.forward([lons[b], lat]);
          for (; x <= b; x++) {
            const i = y * n + x,
              t = (x - a) / Math.max(1, b - a);
            easting[i] = e + (f - e) * t;
            northing[i] = p + (q - p) * t;
          }
        }
      }
    }
    return { g, parts: [...byZone.values()], easting, northing };
  }
  // A bounded TIFF LZW decoder (MSB-first, TIFF early code change).
  function decode(data, length) {
    const out = new Uint8Array(length),
      prefix = new Uint16Array(4096),
      suffix = new Uint8Array(4096),
      stack = new Uint8Array(4097);
    let bits = 9,
      next = 258,
      old = -1,
      first = 0,
      j = 0,
      p = 0;
    while (j < length) {
      requireOk(p + bits <= data.length * 8, 'Truncated land-cover tile.');
      const k = p >> 3;
      let code =
        (((data[k] << 16) | (data[k + 1] << 8) | (data[k + 2] || 0)) >>> (24 - bits - (p & 7))) &
        ((1 << bits) - 1);
      p += bits;
      if (code === 256) {
        bits = 9;
        next = 258;
        old = -1;
        continue;
      }
      if (code === 257) break;
      if (old < 0) {
        requireOk(code < 256);
        out[j++] = first = old = code;
        continue;
      }
      const current = code;
      let top = 0;
      if (code === next) {
        stack[top++] = first;
        code = old;
      }
      requireOk(code < next);
      while (code > 255) {
        requireOk(code >= 258 && top < 4096);
        stack[top++] = suffix[code];
        code = prefix[code];
      }
      stack[top++] = first = code;
      requireOk(j + top <= length);
      while (top) out[j++] = stack[--top];
      if (next < 4096) {
        prefix[next] = old;
        suffix[next] = first;
        next++;
        if (next === (1 << bits) - 1 && bits < 12) bits++;
      }
      old = current;
    }
    requireOk(j === length, 'Incomplete land-cover tile.');
    return out;
  }
  function parse(buf) {
    const view = new DataView(buf),
      get = (k, size) =>
        size === 8
          ? Number(view.getBigUint64(k, true))
          : size === 4
            ? view.getUint32(k, true)
            : view.getUint16(k, true);
    const big = get(2) === 43,
      word = big ? 8 : 4;
    requireOk(get(0) === 0x4949 && (big || get(2) === 42));
    const read = (at) => {
      const count = get(at, big ? 8 : 2);
      requireOk(count > 0 && count < 48);
      let offset = at + (big ? 8 : 2);
      const tags = {};
      for (let i = 0; i < count; i++, offset += big ? 20 : 12) {
        const id = get(offset),
          type = get(offset + 2),
          n = get(offset + 4, word),
          val = offset + 4 + word;
        const bytes = { 3: 2, 4: 4, 12: 8, 16: 8 }[type];
        if (!bytes || !n) continue;
        const ptr = bytes * n <= word ? val : get(val, word);
        tags[id] = { type, n, bytes, ptr };
      }
      function val(id, j = 0) {
        const x = tags[id];
        requireOk(x && j < x.n);
        return x.type === 12 ? view.getFloat64(x.ptr + 8 * j, true) : get(x.ptr + j * x.bytes, x.bytes);
      }
      return { next: get(offset, word), tags, val };
    };
    const file = read(get(word, word));
    const v = file.val;
    let epsg = 0;
    for (let i = 4; i + 3 < file.tags[34735].n; i += 4) if (v(34735, i) === 3072) epsg = v(34735, i + 3);
    requireOk(v(33550) === 10 && v(33550, 1) === 10 && v(33922) === 0 && v(33922, 1) === 0 && epsg);
    const layer = read(read(file.next).next);
    const t = layer.val,
      w = t(256),
      h = t(257),
      block = t(322),
      nx = Math.ceil(w / block),
      ny = Math.ceil(h / block);
    requireOk(
      t(258) === 8 &&
        t(259) === 5 &&
        t(277) === 1 &&
        (!layer.tags[317] || t(317) === 1) &&
        t(323) === block &&
        [256, 512, 1024].includes(block) &&
        Math.abs(w * 4 - v(256)) < 4 &&
        Math.abs(h * 4 - v(257)) < 4,
    );
    for (const a of [layer.tags[324], layer.tags[325]])
      requireOk(a && a.n === nx * ny && a.ptr < 1e8 && [4, 8].includes(a.bytes));
    return {
      w,
      h,
      block,
      nx,
      epsg,
      left: v(33922, 3),
      top: v(33922, 4),
      dx: (10 * v(256)) / w,
      dy: (10 * v(257)) / h,
      offsets: layer.tags[324],
      sizes: layer.tags[325],
    };
  }

  async function range(url, start, last, signal, bytes) {
    const len = last - start + 1;
    requireOk(
      Number.isSafeInteger(start) && Number.isSafeInteger(last) && start >= 0 && len > 0 && len <= 2100000,
    );
    for (let attempt = 0; attempt < 3; attempt++) {
      signal?.throwIfAborted();
      const ctl = new AbortController(),
        stop = () => ctl.abort();
      signal?.addEventListener('abort', stop, { once: true });
      const timeout = setTimeout(stop, 16500);
      try {
        const r = await fetch(url, {
          headers: { Range: 'bytes=' + start + '-' + last },
          signal: ctl.signal,
          referrerPolicy: 'no-referrer',
          credentials: 'omit',
        });
        if (r.status !== 206) {
          await r.body?.cancel();
          if ([403, 404, 416].includes(r.status)) return null;
          throw Error('The annual maps need a connection that supports partial downloads.');
        }
        const b = await r.arrayBuffer();
        requireOk(b.byteLength === len, 'Partial download stopped.');
        bytes?.(len);
        return b;
      } catch (e) {
        signal?.throwIfAborted();
        if (attempt === 2) throw e;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', stop);
      }
    }
  }
  async function pool(tasks, n) {
    let cursor = 0;
    async function run() {
      while (cursor < tasks.length) await tasks[cursor++]();
    }
    await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, run));
  }
  function blockIndex(m, part, t) {
    const coords = new Map(),
      tile = t.block;
    for (const [a, b] of part.runs)
      for (let i = a; i < b; i++) {
        const x = Math.floor((m.easting[i] - t.left) / t.dx),
          y = Math.floor((t.top - m.northing[i]) / t.dy);
        if (x < 0 || x >= t.w || y < 0 || y >= t.h) continue;
        const index = Math.floor(y / tile) * t.nx + Math.floor(x / tile);
        let arr = coords.get(index);
        if (!arr) {
          arr = [];
          coords.set(index, arr);
        }
        arr.push(i, (y % tile) * tile + (x % tile));
      }
    return coords;
  }
  async function landYear(m, part, year, dest, signal, bytes) {
    const url = host + part.name + '_' + year + '.tif';
    const request = (a, b) => range(url, a, b, signal, bytes);
    const header = await request(0, 16383);
    if (!header) return false;
    const t = parse(header);
    requireOk(t.epsg === part.epsg, 'Unexpected land-cover projection.');
    const coords = blockIndex(m, part, t);
    const ids = [...coords.keys()].sort((a, b) => a - b);
    if (!ids.length) return false;
    const lo = ids[0],
      hi = ids.at(-1);
    const first = Math.min(t.offsets.ptr + t.offsets.bytes * lo, t.sizes.ptr + t.sizes.bytes * lo);
    const last =
      Math.max(t.offsets.ptr + t.offsets.bytes * (hi + 1), t.sizes.ptr + t.sizes.bytes * (hi + 1)) - 1;
    const blockDirectory = await request(first, last);
    if (!blockDirectory) return false;
    const table = new DataView(blockDirectory);
    const pick = (tag, i) =>
      tag.bytes === 8
        ? Number(table.getBigUint64(tag.ptr - first + i * 8, true))
        : table.getUint32(tag.ptr - first + i * 4, true);
    const chunks = ids
      .map((id) => ({ id, start: pick(t.offsets, id), size: pick(t.sizes, id) }))
      .filter((c) => c.start && c.size)
      .sort((a, b) => a.start - b.start);
    const groups = [];
    for (const b of chunks) {
      requireOk(b.size > 0 && b.size < 1800000);
      let cur = groups.at(-1);
      if (!cur || b.start - cur.last > 1024 || b.start + b.size - cur.first > 1800000) {
        cur = { first: b.start, last: b.start - 1, rows: [] };
        groups.push(cur);
      }
      cur.rows.push(b);
      cur.last = b.start + b.size - 1;
    }
    await pool(
      groups.map((c) => async () => {
        const pack = await request(c.first, c.last);
        if (!pack) throw Error('An annual land-cover tile is unavailable.');
        for (const { id, start, size } of c.rows) {
          const tile = decode(new Uint8Array(pack, start - c.first, size), t.block * t.block),
            indices = coords.get(id);
          for (let k = 0; k < indices.length; k += 2) dest[indices[k]] = tile[indices[k + 1]];
        }
      }),
      2,
    );
    return true;
  }
  async function load(g, { signal, progress, dates = years, concurrency = 3 } = {}) {
    const m = mapping(g);
    let total = 0,
      done = 0;
    const busy = m.parts.length * dates.length;
    const layers = dates.map(() => new Uint8Array(g.n * g.n));
    const issues = [];
    const tasks = dates.flatMap((year, i) =>
      m.parts.map((part) => async () => {
        let success = false,
          reason;
        try {
          success = await landYear(m, part, year, layers[i], signal, (n) => {
            total += n;
          });
        } catch (e) {
          signal?.throwIfAborted();
          reason = e.message;
        }
        if (!success) issues.push({ year, tile: part.name, reason: reason || 'no image' });
        progress?.({ done: ++done, busy, total, year });
      }),
    );
    await pool(tasks, concurrency);
    return { grid: g, layers, years: dates, tiles: m.parts.map((p) => p.name), issues, total };
  }
  // Portable JSON. One array for each year. Each integer stores the
  // run length in the upper bits, and a land-cover class in the low four.
  function samples(bundle, grid) {
    requireOk(
      bundle?.format === 'rle-classes-v1' && bundle.n === grid.n && bundle.layers?.length === years.length,
    );
    return bundle.layers.map((runs) => {
      const out = new Uint8Array(grid.n ** 2);
      let pos = 0;
      requireOk(Array.isArray(runs) && runs.length <= out.length);
      for (const v of runs) {
        requireOk(Number.isSafeInteger(v) && v >= 16 && v <= 16 * out.length + 15);
        const end = pos + Math.floor(v / 16);
        requireOk(end <= out.length);
        out.fill(v % 16, pos, end);
        pos = end;
      }
      requireOk(pos === out.length);
      return out;
    });
  }
  const api = { samples, years, zone, gridAt, point, indices, load, parse, decode, mapping, blockIndex, host };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Cover = api;
})(typeof self !== 'undefined' ? self : globalThis);
