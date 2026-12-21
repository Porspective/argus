'use strict';
on('method', async () => {
  stop();
  dialog('How ARGUS works', '<p id="methodWait">Opening the test results…</p>', true);
  let b;
  try {
    b = await Earth.asset('benchmark.json');
  } catch (e) {
    if ($('methodWait')) $('methodWait').textContent = 'Results unavailable. Try reloading the site.';
    return;
  }
  if (!$('methodWait')) return;
  const detailed = b.cities
    .map(
      (t) =>
        '<tr><td>' +
        esc(
          {
            brasilia: 'Brasília',
            montpellier: 'Montpellier',
            norcia: 'Norcia',
            rio: 'Rio',
            saclay_w: 'Saclay W.',
            valencia: 'Valencia',
            dubai: 'Dubai',
            lasvegas: 'Las Vegas',
            milano: 'Milan',
            chongqing: 'Chongqing',
          }[t.city],
        ) +
        '</td><td>' +
        fmt(t.model.f1, 3) +
        '</td><td>' +
        fmt(t.baseline.f1, 3) +
        '</td><td>' +
        t.model.hits +
        ' / 5</td></tr>',
    )
    .join('');
  const rows = [
    ['Precision', 'precision'],
    ['Recall', 'recall'],
    ['F1', 'f1'],
    ['True positives', 'tp'],
    ['False alarms', 'fp'],
    ['Missed pixels', 'fn'],
    ['Top five hits', 'hits'],
  ]
    .map(([title, key]) => {
      const value = (n) => (key === 'hits' ? n + ' / 50' : fmt(n, n % 1 ? 3 : 0));
      return (
        '<tr><td>' +
        title +
        '</td><td class="lit">' +
        value(b.model[key]) +
        '</td><td>' +
        value(b.baseline[key]) +
        '</td></tr>'
      );
    })
    .join('');
  $('body').innerHTML =
    '<p><strong>Where should I look first?</strong> This is a review tool for large changes in land cover. A flagged patch can be a new roof, a cleared lot, a field between harvests or a shadow.</p>' +
    '<h3>Try it in 20 seconds</h3><ol><li>Drag the white divider over a pin. The two dates use one map grid.</li><li>Press Changes to see the mask. Lime marks possible change. Gray hatching marks excluded pixels.</li><li>Select a pin or any point for evidence in a 100 m radius. Play the timeline to check whether the change lasts.</li></ol>' +
    '<p>Open Explore for seven examples. Search for a city, landmark, address or coordinates, or pick a point on the map. Select Scan this area to compare two dates. Back to map returns to your location. Each scan covers a square near that location. The boundaries are independent of city limits. To pan with the keyboard, focus the image and use the arrows. Press Space for a date flip, + or − to zoom, and 0 for the full scan.</p>' +
    '<h3>From observation to map</h3><p>ARGUS finds two observations on the same Sentinel-2 tile in the same quarter. It checks local cloud and shadow masks, reads four bands in 10 m cells and measures 42 features, including nearby texture and changes in reflected near-infrared light. A 100-tree gradient-boosted model scores each cell. No language model decides what happened.</p>' +
    '<p>In the default view, each pin is a high-scoring 130 m square, at least 500 m from a higher-ranked pin. Nearby picks can be parts of one site. Largest patches groups side-connected flagged cells into areas of at least 0.5 ha. The labels summarize spectral changes in a 100 m circle. Written notes and source links on the examples are human context. Location names are never model inputs.</p>' +
    '<p>The map excludes pixels near cloud, shadow, unclassified and missing observations. It also filters nearly identical pixels and weak pins. Images are color-adjusted for display. A 10 m pixel can include a road, trees and part of a roof. Dates show satellite overpasses.</p>' +
    '<h3>How well did it do?</h3><p>The model learned from 14 training areas in the <a target="_blank" rel="noopener" href="https://rcdaudt.github.io/oscd/">Onera Satellite Change Detection dataset</a>. I chose both thresholds on training folds. The ten test areas held ' +
    fmt(b.model.tp + b.model.tn + b.model.fp + b.model.fn, 0) +
    ' pixels. RGB ranks the color difference alone.</p>' +
    '<table><thead><tr><th>Test metric</th><th>ARGUS</th><th>RGB</th></tr></thead><tbody>' +
    rows +
    '</tbody></table>' +
    '<p>Precision measures how many flagged pixels matched the labels. Recall measures how many labeled changes the model caught. F1 balances both. ARGUS still missed more than half of the labeled change pixels.</p>' +
    '<p>At five review locations per test area, a hit required at least 20 labeled change pixels within 100 m. ARGUS got one more hit than RGB. That small gap does not establish a consistent advantage.</p>' +
    '<details><summary>All ten test areas</summary><table><thead><tr><th>Area</th><th>F1</th><th>RGB F1</th><th>Hits</th></tr></thead><tbody>' +
    detailed +
    '</tbody></table><p>Valencia was a failure. None of its five review locations met the hit rule.</p></details>' +
    '<p>The test uses original registered image pairs. Live scans use surface reflectance, a scene-quality mask and extra filtering. Treat the benchmark as a model check. Accuracy in a new city is unknown.</p>' +
    '<details><summary>Processing and privacy</summary><p>Examples have cached results. Rerun them in Evidence. Custom scans use the browser’s worker and WebAssembly or a JavaScript fallback. Suggestions come from a local index. Submitting an address, landmark or ambiguous name can send the query to Photon. Selecting a new pin may start a growth summary using regional land-cover files on AWS. In supported areas, checking permits requests citywide aggregates from the city portal. OpenFreeMap and EOX supply map tiles. Coordinates, dates and image requests go to Element 84 and AWS. There is no ARGUS account or tracking service. A shared link includes location information.</p><p>The evidence chart uses the difference between near-infrared and red divided by their sum plus a small stabilizer. A sustained shift needs at least two clear readings before and after a possible break. Other causes, including sun angle, weather and vegetation cycles, remain possible.</p></details>' +
    '<details><summary>Growth outlook</summary><p>Choose AI growth outlook on the map. The separate growth model ranks candidate areas using annual land-cover maps by <a href="https://registry.opendata.aws/io-lulc/" target="_blank" rel="noreferrer">Impact Observatory, Microsoft and Esri</a> from 2017–25 (CC BY 4.0). The result is a scenario for 2027–28. Use Local test for the replay, including misses. <a href="growth-test.json" target="_blank" rel="noreferrer">View all 24 held-out areas.</a></p></details>' +
    '<h3>Sources and code</h3><p>By Porter Robertson · <a target="_blank" rel="noopener" href="https://github.com/Porspective/argus">Source &amp; reproducible test</a> · <a href="benchmark.json" target="_blank" rel="noopener">Raw results</a></p>' +
    '<p class="sub">Contains modified Copernicus Sentinel data 2019–2026. <a href="https://registry.opendata.aws/sentinel-2-l2a-cogs/" target="_blank" rel="noopener">Earth Search / AWS</a>. Map search uses <a href="https://photon.komoot.io/" target="_blank" rel="noopener">Photon</a> and <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>. Street tiles by OpenFreeMap and OpenMapTiles. The 2025 satellite basemap is a mosaic from EOX. The analysis uses separate, dated observations from Earth Search. The local index uses a filtered <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> extract under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Research model credit to the OSCD authors Daudt, Le Saux, Boulch and Gousseau (2018). Model for noncommercial use under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>.</p>' +
    '<button class="big border" id="showSourceList">See the current capture IDs</button>';
  if (!scene || document.body.dataset.view === 'explore') $('showSourceList').hidden = true;
  on('showSourceList', sourcesDialog);
});
