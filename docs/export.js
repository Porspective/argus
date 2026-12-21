/* Browser exports. The GeoTIFF contains a binary classification on the original
   projected grid, not the colorized view. Pixel centers are used for GeoJSON. */
'use strict';
function geoTiff(s, bit) {
  const n = s.grid.size;
  // TIFF IFD. ProjectedCSTypeGeoKey refers to the EPSG UTM grid in STAC.
  const keys = [1, 1, 0, 4, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, s.grid.epsg, 3076, 0, 1, 9001];
  const fields = [
    [256, 4, [n]],
    [257, 4, [n]],
    [258, 3, [8]],
    [259, 3, [1]],
    [262, 3, [1]],
    [273, 4, [0]],
    [277, 3, [1]],
    [278, 4, [n]],
    [279, 4, [n * n]],
    [284, 3, [1]],
    [339, 3, [1]],
    [33550, 12, [10, 10, 0]],
    [33922, 12, [0, 0, 0, s.grid.west, s.grid.north, 0]],
    [34735, 3, keys],
    [42113, 2, [50, 53, 53, 0]],
  ];
  const start = 1024,
    b = new ArrayBuffer(start + n * n),
    v = new DataView(b);
  fields[5][2][0] = start;
  const u16 = (p, x) => v.setUint16(p, x, true),
    u32 = (p, x) => v.setUint32(p, x, true);
  u16(0, 0x4949);
  u16(2, 42);
  u32(4, 8);
  u16(8, fields.length);
  let offset = 256;
  for (let i = 0; i < fields.length; i++) {
    const [tag, t, arr] = fields[i],
      size = { 2: 1, 3: 2, 4: 4, 12: 8 }[t],
      base = 10 + i * 12;
    u16(base, tag);
    u16(base + 2, t);
    u32(base + 4, arr.length);
    const ext = arr.length * size > 4,
      where = ext ? offset : base + 8;
    if (ext) {
      u32(base + 8, where);
      offset += arr.length * size;
    }
    arr.forEach((x, j) => {
      const pos = where + size * j;
      if (t === 3) u16(pos, x);
      else if (t === 4) u32(pos, x);
      else if (t === 2) v.setUint8(pos, x);
      else v.setFloat64(pos, x, true);
    });
  }
  const cells = new Uint8Array(b, start);
  for (let i = 0; i < cells.length; i++) {
    const code = s.bytes[i * 3 + 2];
    cells[i] = code & 1 ? +!!(code & bit) : 255;
  }
  return new Blob([b], { type: 'image/tiff' });
}
function pointsGeoJSON() {
  const observations = pair().map((f) => ({ date: f.meta.date, id: f.meta.id, stac: f.meta.source }));
  const locations = rows().map((p, i) => ({ ...p, index: i }));
  if (focus && focus.index < 0) locations.unshift(focus);
  const grid = scene.grid,
    n = grid.size;
  const props = {
    ranking: method,
    method: method !== 'simple' ? 'ARGUS 1.0' : 'RGB distance',
    before: observations[0].id,
    after: observations[1].id,
  };
  const features = locations.map((p) => {
    const { label, flagged, ok, a, b, all } = detail(p);
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: coord(p) },
      properties: {
        ...props,
        kind: p.index < 0 ? 'manual check' : 'ranked candidate',
        rank: p.index < 0 ? null : p.index + 1,
        signal: label,
        connected_patch_m2: p.size ? p.size * 100 : null,
        radius_m: 100,
        available_pixels: all,
        clear_pixels: ok,
        flagged_pixels: flagged,
        flagged_m2: flagged * 100,
        ndvi_before: a?.ndvi ?? null,
        ndvi_after: b?.ndvi ?? null,
        selected: focus?.x === p.x && focus?.y === p.y,
      },
    };
  });
  const bounds = [
    [0, 0],
    [0, n],
    [n, n],
    [n, 0],
    [0, 0],
  ].map((p) => Earth.lonlat(grid, ...p));
  features.push({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [bounds] },
    properties: {
      ...props,
      kind: 'analysis bounds',
      pixel_m: 10,
      clear_pixels: scene.meta.offsets.validCount,
      flagged_pixels: method !== 'simple' ? scene.meta.count : scene.meta.total,
    },
  });
  return {
    type: 'FeatureCollection',
    observations,
    grid,
    attribution: creditText(),
    notes: 'Review locations only. No individual buildings, dates of construction or causes are inferred.',
    features,
  };
}
function creditText() {
  return (
    'Contains modified Copernicus Sentinel data ' +
    pair()
      .map((f) => year(f.meta.date))
      .join(', ')
  );
}
function proof() {
  const card = canvas(1600, 1080),
    c = card.getContext('2d'),
    bg = '#f5f7fa',
    fg = '#152942',
    dim = '#40536c',
    accent = '#1b54d4',
    n = scene.grid.size;
  const p = focus || { x: Math.floor(n / 2), y: Math.floor(n / 2), index: -1 };
  const { a, b, label, flagged, ok } = detail(p);
  function text(str, x, y, style, color = fg, maxWidth = 1500, right = false) {
    c.font = style;
    c.fillStyle = color;
    c.textAlign = right ? 'right' : 'left';
    c.fillText(str, x, y, maxWidth);
  }
  c.fillStyle = bg;
  c.fillRect(0, 0, 1600, 1080);
  c.drawImage(document.querySelector('#brand img'), 44, 28, 56, 56);
  text('Argus', 115, 71, 'bold 39px Fraunces');
  text('SATELLITE CHANGE DETECTOR', 1555, 66, '24px Plex', dim, 800, true);
  text(scene.info.place, 45, 156, '600 61px Fraunces', fg, 925);
  text(coordinate(coord(p), 5), 1555, 150, '27px Plex', accent, 605, true);
  const sw = clamp(Math.round(n / view.scale), 120, n),
    sh = Math.round((sw * 554) / 748),
    sx = clamp(Math.round(p.x + 0.5 - sw / 2), 0, n - sw),
    sy = clamp(Math.round(p.y + 0.5 - sh / 2), 0, n - sh);
  pair().forEach((f, i) => {
    const x = i ? 808 : 44,
      dy = 235;
    text((i ? 'AFTER  ' : 'BEFORE  ') + when(f.meta.date), x, 210, '24px Plex', i ? accent : dim);
    c.drawImage(imageOf(f), sx, sy, sw, sh, x, dy, 748, 554);
    const cx = x + (748 * (p.x + 0.5 - sx)) / sw,
      cy = dy + (554 * (p.y + 0.5 - sy)) / sh;
    c.save();
    c.beginPath();
    c.rect(x, dy, 748, 554);
    c.clip();
    c.beginPath();
    c.arc(cx, cy, 7480 / sw, 0, Math.PI * 2);
    c.strokeStyle = '#0007';
    c.lineWidth = 6;
    c.stroke();
    c.strokeStyle = accent;
    c.lineWidth = 3;
    c.stroke();
    c.restore();
    text(f.meta.id, x, 822, '20px Plex', dim, 730);
  });
  text(
    label + '  ·  ' + (method !== 'simple' ? 'ARGUS' : 'RGB') + ' review',
    44,
    888,
    '600 36px Fraunces',
    fg,
    900,
  );
  text(
    '100 m radius    /    ' + flagged + ' of ' + ok + ' clear pixels flagged',
    44,
    936,
    '24px Plex',
    dim,
    840,
  );
  text(
    a && b ? 'NDVI   ' + fmt(a.ndvi, 2) + ' → ' + fmt(b.ndvi, 2) : 'Partial coverage',
    1555,
    888,
    '30px Plex',
    fg,
    610,
    true,
  );
  text(
    { true: 'True color', infrared: 'False-color infrared', vegetation: 'NDVI' }[band] +
      '   /   10 m pixels',
    1555,
    936,
    '23px Plex',
    dim,
    660,
    true,
  );
  c.fillStyle = '#c8d4e4';
  c.fillRect(44, 976, 1511, 2);
  text(creditText(), 44, 1037, '22px DM', dim, 835);
  text('porspective.github.io/argus', 1555, 1037, '23px Plex', accent, 670, true);
  return card;
}
function saveBlob(blob, ext) {
  const u = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = u;
  a.download =
    ['argus', scene.key || 'scan', ...pair().map((f) => f.meta.date), method].join('-') + '.' + ext;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}
function exportDialog() {
  if (!scene) return;
  stop();
  const card = proof();
  dialog(
    'Export evidence',
    '<p>The comparison uses ' +
      pair()
        .map((f) => when(f.meta.date))
        .join(' and ') +
      '. The ring marks the 100 m review area around your selection.</p><img class="proof" id="proof" alt="Side by side imagery of the selected location">' +
      '<button class="primary big" id="saveCard">' +
      svg('download') +
      'Download image · PNG</button>' +
      '<button class="location" id="saveGeo"><span><b>Review points · GeoJSON</b><small>Ranked locations, selection, scan boundary and scene IDs</small></span>' +
      svg('download') +
      '</button>' +
      '<button class="location" id="saveTiff"><span><b>Change mask · GeoTIFF</b><small>10 m grid · 1 flagged, 0 unflagged, 255 excluded</small></span>' +
      svg('download') +
      '</button>',
  );
  $('proof').src = card.toDataURL('image/jpeg', 0.86);
  on('saveCard', () =>
    card.toBlob((blob) => {
      if (blob) saveBlob(blob, 'png');
      else alert('Unable to encode this evidence image.');
    }),
  );
  on('saveGeo', () =>
    saveBlob(
      new Blob([JSON.stringify(pointsGeoJSON(), null, 2)], { type: 'application/geo+json' }),
      'geojson',
    ),
  );
  on('saveTiff', () => saveBlob(geoTiff(scene, method !== 'simple' ? 2 : 4), 'tif'));
}
on('exportBtn', exportDialog);
on('shareBtn', () => {
  if (!scene) return;
  stop();
  dialog(
    'Share this comparison',
    '<p>The link opens the selected pair of dates, location, zoom and layers. Anyone with the link can see these coordinates.</p>' +
      '<label for="shareURL" class="micro">Comparison link</label><input id="shareURL" readonly>' +
      '<button id="copyLink" class="primary big">' +
      svg('copy') +
      'Copy link</button>' +
      '<button class="border big" id="saveFromShare">Save area on this device</button><button class="border big" id="downloadMenu">' +
      svg('download') +
      'Export image or map data</button>' +
      '<p style="margin-top:15px" class="sub">Custom comparisons reload the original archive items. Coverage depends on the public data provider.</p>',
  );
  const link = shareURL();
  $('shareURL').value = link;
  on('copyLink', async () => {
    try {
      await navigator.clipboard.writeText(link);
      $('copyLink').textContent = 'Link copied';
    } catch (e) {
      $('shareURL').select();
      $('copyLink').textContent = 'Select Copy in your browser';
    }
  });
  on('saveFromShare', saveWatch);
  on('downloadMenu', exportDialog);
});
