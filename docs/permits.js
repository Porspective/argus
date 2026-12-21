/* Optional cross-check. Fixed citywide queries only. Never send a user's
 * selected point to the permit service. No addresses or names are requested.
 * Jan–Nov is the same completed interval for all three years of this release.
 */
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' ? require('./cover.js') : root.Cover;
  const sources = [
    {
      name: 'Austin',
      lat: 30.272,
      lon: -97.742,
      radius: 38,
      host: 'data.austintexas.gov',
      id: '3syk-w9eu',
      date: 'issue_date',
      where: "permittype='BP' AND work_class='New'",
    },
    {
      name: 'Chicago',
      lat: 41.867,
      lon: -87.684,
      radius: 35,
      host: 'data.cityofchicago.org',
      id: 'ydr8-5enu',
      date: 'issue_date',
      where: "permit_type='PERMIT - NEW CONSTRUCTION'",
    },
    {
      name: 'Seattle',
      lat: 47.61,
      lon: -122.333,
      radius: 23,
      host: 'data.seattle.gov',
      id: '76t5-zqzr',
      date: 'issueddate',
      where: "permittypemapped='Building' AND permittypedesc='New'",
    },
  ];
  const records = [
    {
      name: 'Norman',
      lat: 35.225,
      lon: -97.439,
      radius: 15,
      url: 'https://www.normanok.gov/your-government/departments/planning-and-community-development/gis-services',
      label: 'Norman land use and zoning maps',
    },
    {
      name: 'Oklahoma City',
      lat: 35.47,
      lon: -97.52,
      radius: 24,
      url: 'https://app.okc.gov/applications/developmentservices',
      label: 'Oklahoma City permit search',
    },
    {
      name: 'Austin',
      lat: 30.27,
      lon: -97.742,
      radius: 27,
      url: 'https://www.austintexas.gov/development-services/codes-resources-tools',
      label: 'Austin property and zoning tools',
    },
  ];
  const distance = (a, b) =>
    111.2 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((b.lat * Math.PI) / 180));
  const near = (grid, list = sources) => list.find((s) => distance(grid, s) < s.radius);
  function query(src) {
    const t = src.date;
    const q = new URLSearchParams({
      $select:
        'date_extract_y(' + t + ') AS yr, floor(latitude*250) AS y, floor(longitude*250) AS x, count(*) AS n',
      $where:
        src.where +
        ' AND ' +
        t +
        " >= '2024-01-01' AND " +
        t +
        " < '2026-12-01' AND date_extract_m(" +
        t +
        ') <= 11 AND latitude IS NOT NULL AND longitude IS NOT NULL',
      $group: 'yr,y,x',
      $order: 'yr,y,x',
      $limit: '50000',
    });
    return 'https://' + src.host + '/resource/' + src.id + '.json?' + q;
  }
  const loaded = new Map();
  async function get(src, signal) {
    if (loaded.has(src.id)) return loaded.get(src.id);
    const r = await fetch(query(src), { signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (!r.ok) throw Error('The city portal is unavailable.');
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length || rows.length >= 50000)
      throw Error('Permit coverage incomplete.');
    const grouped = rows.map(({ yr, x, y, n }) => {
      if (
        ![+yr, +x, +y, +n].every(Number.isSafeInteger) ||
        yr < 2024 ||
        yr > 2026 ||
        n < 1 ||
        n > 1e6 ||
        Math.abs(y) > 22500 ||
        Math.abs(x) > 45000
      )
        throw Error('Permit data changed.');
      return { year: +yr, lon: (+x + 0.5) / 250, lat: (+y + 0.5) / 250, count: +n };
    });
    if (new Set(grouped.map((o) => o.year)).size !== 3) throw Error('A comparison year is missing.');
    loaded.set(src.id, grouped);
    return grouped;
  }
  function summarize(d, src, rows) {
    const totals = [0, 0, 0],
      bins = Array(8).fill(0),
      points = [],
      n = d.grid.n;
    let near2026 = 0;
    for (const row of rows) {
      const [u, v] = C.indices(d.grid, row.lon, row.lat);
      if (u < 0 || v < 0 || u >= n || v >= n) continue;
      totals[row.year - 2024] += row.count;
      if (row.year !== 2026) continue;
      const x = u - n / 2,
        y = v - n / 2;
      if (Math.hypot(x, y) <= n / 2 && Math.hypot(x, y) >= 8)
        bins[(Math.round((Math.atan2(x, -y) * 4) / Math.PI) + 8) % 8] += row.count;
      const nearby = d.sites.some((s) => distance(s, row) <= 1);
      if (nearby) near2026 += row.count;
      points.push({ x: u / n, y: v / n, count: row.count, lat: row.lat, lon: row.lon });
    }
    const sum = bins.reduce((a, b) => a + b, 0);
    const lead = bins.indexOf(Math.max(...bins)),
      fraction = sum ? bins[lead] / sum : 0;
    return {
      source: src,
      totals,
      bins,
      points,
      near2026,
      lead:
        sum >= 20 && fraction >= 0.18 && (bins[lead] - [...bins].sort((a, b) => b - a)[1]) / sum >= 0.04
          ? lead
          : null,
      fraction,
    };
  }
  const api = { near, records, sources, query, get, distance, summarize };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Permits = api;
})(typeof self !== 'undefined' ? self : globalThis);
