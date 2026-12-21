/* GeoNames cities500. Fetch a letter shard, never the actual typed string.
 * Keep a small LRU to limit memory on phones. The older capital / city index
 * remains available as a fallback when a shard is missing. */
const Towns = (() => {
  const states =
    'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming|DC District of Columbia'.split(
      '|',
    );
  const US = Object.fromEntries(states.map((v) => [v.slice(0, 2).toLowerCase(), v.slice(3).toLowerCase()]));
  const shards = new Map(),
    regions = new Map();
  const keyOf = (q) => (/^[a-z]/.test(q) ? q[0] : 'misc');
  const code = (country) => {
    if (!regions.has(country)) {
      const v = normalized(regionNames.of(country));
      const aliases = {
        US: ['usa', 'united states of america'],
        GB: ['uk', 'england', 'great britain'],
        AE: ['uae'],
        KR: ['korea'],
        MX: ['méxico'],
      };
      regions.set(country, [country.toLowerCase(), v, ...(aliases[country] || [])]);
    }
    return regions.get(country);
  };
  function prepare(row) {
    const names = [row[0], row[5], ...(row[6] || [])].filter(Boolean).map(normalized);
    const region = (row[4] || '').toLowerCase();
    return { row, names: [...new Set(names)], country: code(row[1]), region, full: US[region] || '' };
  }
  function load(value) {
    const q = normalized(value);
    if (!q) return Promise.resolve();
    const key = keyOf(q);
    if (shards.has(key)) return shards.get(key).promise;
    if (shards.size >= 5) shards.delete(shards.keys().next().value);
    const shard = {};
    shards.set(key, shard);
    shard.promise = fetch('data/cities/' + key + '.bin')
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
        shard.items = data.map(prepare);
      })
      .catch(() => {
        shards.delete(key);
      });
    return shard.promise;
  }
  function find(value, fallback) {
    const q = normalized(value),
      list = shards.get(keyOf(q))?.items || fallback || [];
    const buckets = [[], [], [], []];
    for (const v of list) {
      let r = 7;
      for (const name of v.names) {
        if (!name) continue;
        if (name === q) {
          r = 0;
          break;
        }
        if (q.startsWith(name + ' ')) {
          const rest = q.slice(name.length + 1);
          if (
            (v.region && [v.region, v.full].includes(rest)) ||
            v.country.includes(rest) ||
            (v.region && v.country.some((c) => rest === v.region + ' ' + c || rest === v.full + ' ' + c))
          ) {
            r = 1;
            break;
          }
          if (rest.length >= 2 && [v.full, ...v.country].some((s) => s.startsWith(rest))) r = Math.min(r, 3);
        }
        if (name.startsWith(q)) r = Math.min(r, 2);
      }
      if (r > 3 || buckets[r].length >= 8) continue;
      buckets[r].push({ ...locationLabel(v.row), exact: r < 2, zoom: 12 });
      if (buckets[0].length === 8) break;
    }
    const matches = [];
    for (const pt of buckets.flat()) {
      if (
        !matches.some((p) => p.place === pt.place && Math.abs(pt.lat - p.lat) + Math.abs(pt.lon - p.lon) < 0.02)
      )
        matches.push(pt);
    }
    return matches.slice(0, 8);
  }
  return { prepare, load, find };
})();
