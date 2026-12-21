/* The map is the only geographic coordinate system used for overlay display.
 * Workers own individual downloads. Changing a selection cancels the prior one.
 */
const Outlook = (() => {
  const pane = $('growthPane'),
    paint = $('outlookPaint'),
    legend = $('zoneLegend'),
    spots = $('spots');
  const km = (n) => Number(n).toFixed(1) + ' km';
  const pct = (n) => (n == null ? '—' : (n * 100).toFixed(1) + '%');
  const whole = (n) => Math.round(n * 100) + '%';
  const delta = (n) => (n > 0 ? '+' : '') + (n * 100).toFixed(1) + ' pp';

  const light = () => innerWidth <= 760;
  const modes = ['next', 'past', 'test'];
  const names = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
  const source =
    '<a href="https://registry.opendata.aws/io-lulc/" target="_blank" rel="noreferrer">IO · Esri · Microsoft</a>';
  let p,
    api,
    worker,
    previewTimer,
    session = 0,
    busy = false,
    shown = false,
    data,
    mode = 'next',
    n = 512,
    bodyYear = -1,
    activeIndex = -1,
    chosen = null,
    focus = 'neighborhood',
    stateKey,
    lastProgress = null;
  const recent = new Map();
  const opened = () => shown;
  const size = (n) => (n * 0.04).toFixed(2);
  function key() {
    return [p.lat.toFixed(6), p.lon.toFixed(6), n].join('/');
  }
  const plain = () => 'map=' + p.lat.toFixed(6) + ',' + p.lon.toFixed(6) + (p.key ? '&at=' + p.key : '');
  let savedSpot = null,
    reopenHomes = false;
  function link() {
    const extra = !p.key && p.place && p.exact ? '&name=' + encodeURIComponent(p.place.slice(0, 58)) : '';
    const lens = focus === 'neighborhood' ? '' : '&lens=' + focus;
    const area = chosen
      ? '&spot=' + chosen.lat.toFixed(6) + ',' + chosen.lon.toFixed(6)
      : activeIndex >= 0
        ? '&area=' + (activeIndex + 1)
        : '';
    const housing = mode === 'next' && ($('housingCompare')?.open || reopenHomes) ? '&housing=1' : '';
    return plain() + '&growth=' + n + '&mode=' + mode + extra + lens + area + housing;
  }
  function attach(place, ops) {
    p = place;
    api = ops;
  }
  function abort() {
    stopPlaying();
    resetRecords();
    homeTask = null;
    session++;
    clearTimeout(previewTimer);
    worker?.terminate();
    worker = null;
    busy = false;
  }
  function dismiss() {
    if (shown) {
      document.body.classList.remove('growth-mode');
      shown = false;
      pane.hidden = paint.hidden = legend.hidden = true;
      $('mapMark').hidden = false;
      $('selection').hidden = false;
    }
    abort();
  }
  function clear() {
    dismiss();
    data = chosen = null;
    n = 512;
    activeIndex = -1;
    bodyYear = -1;
    lastProgress = null;
  }
  function back() {
    dismiss();
    updateHash(plain());
    api.restore();
    $('growthOpen')?.focus({ preventScroll: true });
    mini();
  }
  function mini() {
    const el = $('miniTrend');
    if (!el || !p || shown) return;
    const prefix = Math.round(0.04 * n) + ' km outlook · ';
    const text = busy
      ? 'Checking local growth…'
      : data
        ? data.sites.length
          ? prefix + (data.outlook.name === 'Mixed' ? 'Several directions' : data.outlook.name + ' leads')
          : 'See the land-cover history'
        : '';
    el.onclick = () => start(n);
    el.hidden = !text;
    if (text) el.innerHTML = svg('trend') + '<span>' + esc(text) + '</span>' + svg('next');
  }
  function preview() {
    if (!p || p.lat >= 84 || p.lat < -80 || navigator.connection?.saveData) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      if (!shown && !$('selection').hidden && document.body.dataset.view === 'explore') request();
    }, 550);
  }
  function header() {
    return (
      '<div class="growthTop"><button id="growthBack" aria-label="Back to place">' +
      svg('arrow') +
      '<span>Place</span></button><b>' +
      svg('trend') +
      'Growth outlook</b><button aria-label="Share outlook" title="Share outlook" id="growthShare">' +
      svg('share') +
      '</button></div>' +
      '<div class="growthHeading"><h2 title="' +
      esc(p.place) +
      '">' +
      esc(p.place) +
      '</h2><select aria-label="Outlook width" id="growthSize">' +
      [256, 512, 1024]
        .map(
          (v) =>
            '<option value="' +
            v +
            '" ' +
            (n === v ? 'selected' : '') +
            '>' +
            Math.round(v * 0.04) +
            ' km</option>',
        )
        .join('') +
      '</select></div>'
    );
  }
  function bindHeader() {
    on('growthBack', back);
    on('growthShare', async () => {
      const url = new URL(location.href);
      url.hash = link();
      try {
        await navigator.clipboard.writeText(url.href);
        toast('Copied the outlook link. It includes the selected coordinates.');
      } catch {
        dialog(
          'Share this outlook',
          '<p>This link includes the selected coordinates.</p><input id="outlookURL" aria-label="Outlook link" readonly value="' +
            esc(url.href) +
            '">',
        );
        $('outlookURL').select();
      }
    });
    $('growthSize').onchange = (e) => start(+e.target.value, mode);
  }
  function progress(msg, ratio) {
    lastProgress = [msg, ratio];
    if (!shown) return;
    if (!$('growthProgress')) {
      pane.innerHTML =
        header() +
        '<div class="growthLoading" role="status"><strong>Reading the city’s history</strong><progress id="growthProgress" max="1"></progress><p id="growthText"></p><small>2017–2025 · Annual satellite maps</small></div>';
      bindHeader();
    }
    $('growthProgress').value = ratio;
    $('growthText').textContent = msg;
  }
  function fail(message) {
    abort();
    mini();
    if (!shown) return;
    pane.innerHTML =
      header() +
      '<div class="growthLoading"><strong>Outlook unavailable</strong><p>' +
      esc(message) +
      '</p><button id="growthRetry" class="primary">Try again</button> <button id="growthPick">Back to map</button><div id="countyData"></div></div>';
    loadHomes(null);
    bindHeader();
    on('growthRetry', () => start(n, mode));
    on('growthPick', back);
  }
  function request() {
    clearTimeout(previewTimer);
    if (busy && stateKey === key()) {
      if (shown) progress(...(lastProgress || ['Reading annual maps', 0.04]));
      return;
    }
    abort();
    data = null;
    stateKey = key();
    if (recent.has(stateKey)) {
      data = recent.get(stateKey);
      if (shown) display();
      else mini();
      return;
    }
    if (!('Worker' in window)) return fail('A modern browser with web workers is needed for this analysis.');
    const id = session;
    busy = true;
    progress('Connecting to the annual maps', 0.03);
    mini();
    const w = (worker = new Worker('outlook-worker.js?v=4'));
    const alarm = setTimeout(() => {
      if (id === session && busy) fail('The map service took too long. Try a smaller area.');
    }, 90000);
    w.onmessage = ({ data: m }) => {
      if (id !== session) return;
      if (m.type === 'progress') {
        progress(m.text, m.ratio);
        return;
      }
      clearTimeout(alarm);
      if (m.type === 'error') {
        fail(m.message);
        return;
      }
      w.terminate();
      worker = null;
      busy = false;
      data = m.report;
      if (data.grid.n <= 512) {
        if (recent.size >= 3) recent.delete(recent.keys().next().value);
        recent.set(stateKey, data);
      }
      if (shown) display();
      else mini();
    };
    w.onerror = () => {
      clearTimeout(alarm);
      if (id === session) fail('The analysis worker could not start. Reload or try again.');
    };
    w.postMessage({ lat: p.lat, lon: p.lon, n });
  }
  function start(width = 512, tab = 'next', params = null) {
    if (!p) return;
    stopPlaying();
    n = width;
    mode = modes.includes(tab) ? tab : 'next';
    savedSpot = params;
    reopenHomes = mode === 'next' && params?.get('housing') === '1';
    if (params) focus = Object.hasOwn(lensLabels, params.get('lens')) ? params.get('lens') : 'neighborhood';
    activeIndex = -1;
    chosen = null;
    bodyYear = -1;
    shown = true;
    document.body.classList.add('growth-mode');
    $('selection').hidden = true;
    $('mapMark').hidden = true;
    $('crosshair').hidden = $('centerScan').hidden = $('resume').hidden = true;
    paint.hidden = legend.hidden = true;
    pane.hidden = false;
    pane.innerHTML = '';
    updateHash(link());
    fit();
    request();
  }
  function offset() {
    if (light()) {
      if (innerHeight <= 520) return [Math.min(149, innerWidth * 0.235), 5];
      const end = innerHeight * (innerHeight <= 680 ? 0.58 : 0.56) - 74;
      return [0, (118 + end) / 2 - innerHeight / 2];
    }
    return [Math.min(181, innerWidth * 0.19), 8];
  }
  function fit(animate = true) {
    const engine = api?.deck();
    if (!engine || !shown) return;
    const side = light()
      ? innerHeight <= 520
        ? Math.min(innerWidth * 0.41, innerHeight - 165)
        : Math.min(innerWidth - 65, innerHeight * (innerHeight <= 680 ? 0.58 : 0.56) - 208)
      : Math.min(innerWidth - 466, innerHeight - 216);
    const span = (n * 40) / Math.cos((p.lat * Math.PI) / 180);
    const zoom = Math.log2((40075016.69 * Math.max(side, 116)) / (512 * span));
    engine.aim({ ...p, zoom, mapOffset: offset() }, animate);
    measure(engine);
  }
  function measure(engine) {
    if (!shown || paint.hidden || !engine || !data) return;
    const grid = data.grid;
    const center = engine.project(grid),
      width = ((grid.east - grid.west) * 512 * 2 ** engine.zoom()) / 360;
    // Only the transformed bitmap scales. Labels and their hit areas stay in CSS pixels.
    const x = center.x - width / 2,
      y = center.y - width / 2;
    const can = $('zones');
    can.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + width / can.width + ')';
    for (const el of paint.querySelectorAll('[data-x]')) {
      el.style.left = x + +el.dataset.x * width + 'px';
      el.style.top = y + +el.dataset.y * width + 'px';
    }
  }

  function paintMap() {
    const d = data,
      canvas = $('zones'),
      side = d.n,
      ctx = canvas.getContext('2d');
    canvas.width = canvas.height = side;
    const img = ctx.createImageData(side, side),
      bytes = img.data;
    const set = (j, r, g, b, a) => {
      bytes[j] = r;
      bytes[j + 1] = g;
      bytes[j + 2] = b;
      bytes[j + 3] = a;
    };
    for (let y = 0, k = 0; y < side; y++)
      for (let x = 0; x < side; x++, k++) {
        const i = (y >> 3) * d.w + (x >> 3),
          j = k * 4;
        if (mode === 'next') {
          if (d.high[i] && d.eligible[k]) set(j, 105, 47, 234, 76 + 0.62 * d.high[i]);
          else if (d.high[i] && d.water[i] < 0.2) set(j, 97, 61, 219, 39);
          if (d.change[k] === 1) set(j, 0, 132, 118, 200);
        } else if (mode === 'past') {
          if (bodyYear >= 0) {
            if (d.layers[bodyYear][k] === 7) set(j, 18, 92, 175, 147);
          } else if (d.timeline.diff[k] === 1) set(j, 0, 134, 106, 213);
          else if (d.timeline.diff[k] === 2) set(j, 217, 95, 30, 204);
        } else {
          const predicted = d.test.found[i] === 1,
            hit = d.test.actual[i] && d.test.actualSamples?.[k];
          if (predicted) set(j, 106, 55, 223, 115);
          if (hit) {
            if (predicted) set(j, 0, 133, 113, 252);
            else set(j, 219, 81, 22, 235);
          }
        }
      }
    ctx.putImageData(img, 0, 0);
    const permits = mode === 'next' && showPermits && civic;
    if (permits) drawRecords(ctx, side);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#18365c91';
    ctx.setLineDash([6, 3]);
    ctx.strokeRect(0.8, 0.8, side - 1.6, side - 1.6);
    spots.innerHTML = '<span class="growthOrigin" data-x=".5" data-y=".5" aria-hidden="true"></span>';
    if (mode === 'next')
      d.sites.forEach((s, i) => {
        const node = document.createElement('button');
        node.className = 'growthPin';
        node.dataset.x = (s.x + 0.5) / d.w;
        node.dataset.y = (s.y + 0.5) / d.w;
        node.textContent = i + 1;
        node.title = 'Area ' + (i + 1) + ' · ' + s.name + ', ' + km(s.distance);
        node.setAttribute('aria-label', node.title);
        node.setAttribute('aria-pressed', i === activeIndex);
        node.onclick = () => pickSite(i, true);
        spots.append(node);
      });
    if (chosen) {
      const x = ((chosen.i % d.w) + 0.5) / d.w,
        y = (Math.floor(chosen.i / d.w) + 0.5) / d.w;
      spots.insertAdjacentHTML(
        'beforeend',
        '<span class="growthInspect" data-x="' + x + '" data-y="' + y + '"></span>',
      );
    }
    const items =
      mode === 'next'
        ? [...(d.sites.length ? [['violet', '2027–28 signal']] : []), ['teal', 'Recent gain']]
        : mode === 'past'
          ? bodyYear < 0
            ? [
                ['teal', 'Built gain'],
                ['amber', 'Built loss'],
              ]
            : [['marine', 'Built in ' + d.years[bodyYear]]]
          : [
              ['violet', 'Picked'],
              ['teal', 'Hit'],
              ['amber', 'Miss'],
            ];
    if (permits) items.push(['permitKey', 'Permits']);
    legend.innerHTML =
      '<div>' +
      items.map(([color, text]) => '<span><i class="' + color + '"></i>' + text + '</span>').join('') +
      '</div><button id="growthFit" title="Fit area" aria-label="Fit outlook area">' +
      svg('cross') +
      '</button>';
    on('growthFit', () => fit());
    legend.hidden = paint.hidden = false;
    measure(api.deck());
  }
  function pickSite(i, zoom = false) {
    const a = data.sites[i];
    activeIndex = i;
    chosen = null;
    const engine = api.deck();
    if (engine && zoom)
      engine.aim({ ...a, zoom: Math.max(12.1, Math.min(14.2, engine.zoom() + 0.75)), mapOffset: offset() });
    renderMain();
    paintMap();
  }
  function inspect(target) {
    if (!shown) return false;
    if (!data) return false;
    const d = data;
    const [u, v] = Cover.indices(d.grid, target.lon, target.lat);
    if (u < 0 || u >= d.n || v < 0 || v >= d.n) return false;
    const x = Math.floor(u / 8),
      y = Math.floor(v / 8);
    activeIndex = -1;
    chosen = { ...target, i: y * d.w + x };
    renderMain();
    paintMap();
    return true;
  }

  function bearingText(s) {
    return s.name === 'Near center' ? 'Near the center' : km(s.distance) + ' ' + s.name.toLowerCase();
  }
  function chart(d, full = false) {
    const series = d.timeline.counts.map((v) => (v / d.timeline.valid) * 100);
    const min = Math.max(0, Math.min(...series) - 0.35),
      max = Math.min(100, Math.max(...series) + 0.35);
    const h = full ? 67 : 37,
      w = 316,
      selected = bodyYear < 0 ? 8 : bodyYear;
    const points = series.map((value, i) => [
      5 + (i * (w - 10)) / 8,
      h - 5 - ((h - 10) * (value - min)) / (max - min),
    ]);
    const line = points.map((v) => v.join(',')).join(' ');
    const svg =
      '<svg class="trendLine" viewBox="0 0 ' +
      w +
      ' ' +
      h +
      '" role="img" aria-label="' +
      esc(d.years.map((year, i) => year + ' ' + series[i].toFixed(1) + '% built').join(', ')) +
      '">' +
      '<polygon points="5,' +
      h +
      ' ' +
      line +
      ' ' +
      (w - 5) +
      ',' +
      h +
      '" fill="#07877514"/><polyline points="' +
      line +
      '" fill="none" stroke="#0a806c" stroke-width="2.1" stroke-linejoin="round"/>' +
      points
        .map(
          ([x, y], i) =>
            '<circle r="' +
            (i === selected ? 4 : 2.6) +
            '" cx="' +
            x +
            '" cy="' +
            y +
            '" fill="' +
            (i === selected ? '#045e58' : 'white') +
            '" stroke="#0a806c" stroke-width="1.7"><title>' +
            d.years[i] +
            ' · ' +
            series[i].toFixed(1) +
            '%</title></circle>',
        )
        .join('') +
      '</svg>';
    return (
      '<div class="growthGraph"><div><span>Built cover</span><b>' +
      series[0].toFixed(1) +
      '% → ' +
      series[selected].toFixed(1) +
      '%</b></div>' +
      svg +
      '<div class="graphYears"><span>2017</span><span>2021</span><span>2025</span></div></div>'
    );
  }

  // Keep the county evidence separate from the model and the citywide query.
  // Selecting a watch area can cross a county line within the same square.
  let homeTask;
  const fmt = (n) => n.toLocaleString('en-US');
  const unitMix = [
    ['single', '1 unit'],
    ['twoToFour', '2–4 units'],
    ['fivePlus', '5+ units'],
  ];
  function homeAdvice(r) {
    if (r.estimated || r.small) return homeCheck(r);
    const [, last, now] = r.janOct;
    const change = (key) => Math.abs(now[key] - last[key]);
    const [[key]] = unitMix.slice().sort(([a], [b]) => change(b) - change(a));
    if (change(key) < 20) return homeCheck(r);
    const type = {
      single: 'In single-unit buildings',
      twoToFour: 'In buildings with 2–4 homes',
      fivePlus: 'In buildings with 5+ homes',
    }[key];
    return (
      type +
      ', authorizations ' +
      (last[key] < now[key] ? 'rose' : 'fell') +
      ' from ' +
      fmt(last[key]) +
      ' to ' +
      fmt(now[key]) +
      '. ' +
      homeCheck(r)
    );
  }
  function homeCheck(r) {
    const [, prior, latest] = r.janOct;
    if (r.estimated)
      return 'Much of this comparison is estimated. Confirm the counts with the local permitting office before relying on a change.';
    if (r.small)
      return 'A few projects can change these totals. Check individual applications and start dates.';
    const big = Math.abs(latest.fivePlus - prior.fivePlus);
    const large =
      (big > 0 && big >= Math.max(20, Math.abs(r.diff) * 0.4)) || latest.fivePlus >= latest.units * 0.5;
    if (focus === 'business')
      return large
        ? 'Look up opening dates for large residential projects and check nearby foot traffic before estimating new customers.'
        : 'Compare occupied homes along your route with recent authorizations. New customers may be far from the search point.';
    if (focus === 'city')
      return large
        ? 'Check the largest apartment sites against utility capacity and transit access. A single approval can move the county total.'
        : 'Compare subdivision plats and utility extensions with the areas on the map. Check how much of the county total falls inside the city.';
    if (large)
      return 'Check which large residential projects have started and how their access roads connect to your commute.';
    if (r.relative < -0.1)
      return 'Check the latest starts and completions. Earlier projects could still be adding homes despite fewer approvals.';
    if (r.relative > 0.1)
      return 'Check which subdivisions are underway and compare their access roads with the streets you use.';
    return 'Compare nearby permits with completed homes. Growth can move across the county even with similar totals.';
  }
  function homePanel(r, where) {
    if (!r) return '';
    if (r.edge)
      return '<p class="countyCaution">Near a mapped county edge. Move the pin farther inside the county to check housing permits.</p>';
    const [, last, now] = r.janOct;
    const rate = r.relative;
    const tag =
      rate == null
        ? ''
        : Math.abs(rate) < 0.005
          ? 'Steady'
          : (rate > 0 ? '+' : '−') + Math.round(Math.abs(rate) * 100) + '%';
    const meter = Math.max(1, ...r.janOct.map((v) => v?.units || 0));
    const mix = unitMix
      .map(
        ([key, label]) =>
          '<tr><th scope="row">' +
          label +
          '</th><td>' +
          fmt(last[key]) +
          '</td><td>' +
          fmt(now[key]) +
          '</td></tr>',
      )
      .join('');
    const annual = r.annual
      .filter(Boolean)
      .map((v) => '<span>' + v.period + ' <b>' + fmt(v.units) + '</b></span>')
      .join('');
    return (
      '<details id="housingCompare" class="housePanel"><summary><span class="houseHead"><b>' +
      esc(r.name) +
      '</b><i aria-hidden="true"></i></span>' +
      '<span class="houseWhat">Housing units authorized · Jan–Oct</span>' +
      '<span class="houseCompare"><span>2025 <b>' +
      fmt(last.units) +
      '</b></span><span aria-hidden="true">→</span><span>2026 <b>' +
      fmt(now.units) +
      '</b></span>' +
      (tag ? '<strong>' + tag + '</strong>' : '') +
      '</span></summary><div class="houseData">' +
      '<p>Entire county containing ' +
      esc(where) +
      '. Includes estimates. A permit can expire before construction starts.</p>' +
      '<div class="houseBars">' +
      r.janOct
        .filter(Boolean)
        .map(
          (v) =>
            '<div><span>' +
            v.period.slice(0, 4) +
            '</span><span><i style="width:' +
            ((100 * v.units) / meter).toFixed(2) +
            '%"></i></span><b>' +
            fmt(v.units) +
            '</b></div>',
        )
        .join('') +
      '</div>' +
      '<table><caption>Authorized homes · Jan–Oct</caption><thead><tr><th scope="col">Building size</th><th scope="col">2025</th><th scope="col">2026</th></tr></thead><tbody>' +
      mix +
      '</tbody></table>' +
      '<p id="housingTip">' +
      esc(homeAdvice(r)) +
      '</p>' +
      '<small>Units estimated for missing reports · 2025 (' +
      fmt(last.imputed) +
      ') · 2026 (' +
      fmt(now.imputed) +
      ')</small>' +
      '<div class="houseAnnual"><b>Full calendar years</b><div>' +
      annual +
      '</div></div>' +
      '<small>U.S. Census Bureau · <a href="' +
      r.provider +
      '" target="_blank" rel="noreferrer">County files</a> · <a href="https://www.census.gov/construction/bps/methodology.html" target="_blank" rel="noreferrer">Method</a><br>Separate from the forecast. Figures may change.</small></div></details>'
    );
  }
  function loadHomes(spot) {
    const expand = reopenHomes;
    reopenHomes = false;
    const pin = spot || p,
      where = spot ? (spot.rank ? 'area ' + spot.rank : 'the selected point') : 'the map center';
    const target = $('countyData');
    const job = (homeTask = { lat: pin.lat, lon: pin.lon, where, report: null });
    if (!window.CountyHousing || !CountyHousing.possible(job)) return;
    job.ready = CountyHousing.get(job)
      .then((r) => {
        if (homeTask !== job || !shown) return;
        job.report = r;
        if (target?.isConnected) {
          target.innerHTML = homePanel(r, where);
          const details = target.querySelector('details');
          if (details) {
            details.ontoggle = () => {
              if (!target.isConnected || homeTask !== job || !shown) return;
              if (details.open) details.scrollIntoView({ block: 'start', behavior: 'instant' });
              updateHash(link());
            };
            if (expand) details.open = true;
          }
        }
      })
      .catch(() => {
        // A missing optional file does not block the base analysis or export.
        if (homeTask !== job || !shown || !target?.isConnected) return;
        target.innerHTML = '<button class="contextLink" id="retryCounty">Retry county housing data</button>';
        on('retryCounty', () => {
          target.replaceChildren();
          loadHomes(spot);
        });
      });
  }

  // Permit evidence is deliberately outside the model. The city query is
  // triggered by the user and can fail without changing a growth result.
  let civic,
    recordState = '',
    recordTask,
    showPermits = false;
  function resetRecords() {
    recordTask?.abort();
    recordTask = null;
    recordState = '';
    civic = null;
    showPermits = false;
  }
  const cityURL = (src) => 'https://' + src.host + '/d/' + src.id;
  function recordView() {
    const d = data,
      src = Permits.near(d.grid);
    const guide = Permits.near(d.grid, Permits.records);
    const extras = guide
      ? '<a class="localSource" target="_blank" rel="noreferrer" href="' +
        guide.url +
        '">' +
        svg('open') +
        guide.label +
        '</a>'
      : '';
    if (!src) return extras;
    const end =
      '<small><a href="' +
      cityURL(src) +
      '" target="_blank" rel="noreferrer">' +
      src.name +
      ' open data</a> · Issued permits, Jan–Nov each year. City records cover part of the map and may be revised.</small>';
    let block = '';
    if (recordState === 'loading') block = '<p role="status">Reading citywide totals by area…</p>';
    else if (!civic)
      block =
        (recordState === 'error'
          ? '<p role="alert">City records are unavailable. The satellite model still works.</p>'
          : '') +
        '<button class="contextLink" id="getRecords">' +
        pre('Check ' + src.name + ' permits') +
        '</button>';
    else {
      const { totals, points, lead, near2026 } = civic;
      const detail =
        lead == null
          ? 'No clear permit direction.'
          : 'The largest share of permits was ' +
            names[lead].toLowerCase() +
            ' of the pin.' +
            (d.sites.length && d.outlook.name !== 'Mixed'
              ? ' That ' +
                (lead === d.outlook.key ? 'matches' : 'differs from') +
                ' the model’s leading direction.'
              : '');
      const s = chosen || d.sites[activeIndex];
      const nearby = s ? points.reduce((v, o) => v + (Permits.distance(s, o) <= 1 ? o.count : 0), 0) : near2026;
      const area = s ? 'the selected point' : 'a numbered area';
      block =
        '<strong>' +
        src.name +
        ' building permits</strong>' +
        '<div class="compareCounts">' +
        totals
          .map(
            (count, i) =>
              '<div><b>' + count.toLocaleString('en-US') + '</b><small>' + (2024 + i) + '</small></div>',
          )
          .join('') +
        '</div>' +
        (totals[2]
          ? '<p>In 2026, ' +
            (s || d.sites.length
              ? nearby.toLocaleString('en-US') +
                ' of ' +
                totals[2].toLocaleString('en-US') +
                ' new-construction records in this square were within about 1 km of ' +
                area +
                '. '
              : '') +
            detail +
            '</p>' +
            '<button id="paintRecords" aria-pressed="' +
            showPermits +
            '"><i class="permitKey"></i>' +
            (showPermits ? 'Hide' : 'Show') +
            ' 2026 permit clusters</button>'
          : '<p>No 2026 records in this square. It may be outside city coverage.</p>') +
        '<p class="disclaimer">Counts use approximate grid centers. A permit can be canceled or remain unbuilt. Records are separate from the AI.</p>';
    }
    return '<section class="permitCheck">' + block + end + '</section>' + extras;
  }
  async function loadRecords() {
    const d = data,
      src = Permits.near(d.grid);
    if (!src) return;
    const task = (recordTask = new AbortController());
    recordState = 'loading';
    refresh();
    const timer = setTimeout(() => task.abort(), 32000);
    try {
      const rows = await Permits.get(src, task.signal);
      if (task !== recordTask || !shown || data !== d) return;
      civic = Permits.summarize(d, src, rows);
      showPermits = civic.points.length > 0;
      recordState = 'loaded';
    } catch {
      if (task === recordTask) recordState = 'error';
    } finally {
      clearTimeout(timer);
      if (task === recordTask && shown && data === d) {
        recordTask = null;
        refresh();
        paintMap();
      }
    }
    function refresh() {
      const box = $('localRecords');
      if (!box) return;
      box.innerHTML = recordView();
      bindRecords();
    }
  }
  function bindRecords() {
    if ($('getRecords')) on('getRecords', loadRecords);
    if ($('paintRecords'))
      on('paintRecords', () => {
        showPermits = !showPermits;
        active('paintRecords', showPermits);
        $('paintRecords').innerHTML =
          '<i class="permitKey"></i>' + (showPermits ? 'Hide' : 'Show') + ' 2026 permit clusters';
        paintMap();
      });
  }
  function drawRecords(ctx, side) {
    ctx.save();
    for (const b of civic.points) {
      ctx.beginPath();
      ctx.arc(b.x * side, b.y * side, Math.min(6, 1.6 + Math.log2(b.count) * 0.78), 0, Math.PI * 2);
      ctx.fillStyle = '#ffaf1e';
      ctx.fill();
      ctx.lineWidth = 0.95;
      ctx.strokeStyle = '#63330a';
      ctx.stroke();
    }
    ctx.restore();
  }

  let playTimer;
  const lensLabels = { neighborhood: 'Living here', business: 'Business', city: 'Planning' };
  function stopPlaying() {
    clearInterval(playTimer);
    playTimer = 0;
    const control = $('growthPlay');
    if (control) {
      control.innerHTML = svg('play');
      control.setAttribute('aria-label', 'Play annual map');
    }
  }
  function display() {
    const restore = savedSpot;
    savedSpot = null;
    pane.innerHTML =
      header() +
      '<nav id="growthTabs" aria-label="Explore growth">' +
      modes
        .map((t, i) => '<button data-mode="' + t + '">' + ['Outlook', 'History', 'Local test'][i] + '</button>')
        .join('') +
      '</nav>' +
      '<section id="growthBody" tabindex="0" aria-label="Outlook details"></section>';
    bindHeader();
    for (const e of pane.querySelectorAll('[data-mode]')) e.onclick = () => setMode(e.dataset.mode);
    if (restore) {
      const spot = restore.get('spot') || '',
        area = Number(restore.get('area')) - 1;
      const point = spot.length <= 48 ? userPoint(spot) : null;
      if (point && Math.abs(point.lon) <= 180 && Math.abs(point.lat) < 85 && inspect(point)) return;
      if (Number.isInteger(area) && area >= 0 && area < data.sites.length && mode === 'next') {
        pickSite(area, true);
        return;
      }
    }
    renderMain();
    paintMap();
  }
  function setMode(tab) {
    stopPlaying();
    mode = tab;
    bodyYear = -1;
    chosen = null;
    activeIndex = -1;
    updateHash(link());
    renderMain();
    paintMap();
  }
  function cell(s) {
    const d = data,
      i = s.i;
    return s.stats || { built: d.built[i], gains: d.gain[i], eligible: d.open[i], water: d.water[i] };
  }
  function checks(d, s) {
    if (!s)
      return 'Compare the 2017 and 2025 maps. Check recent permits before drawing conclusions about new development.';
    const f = cell(s);
    const area = s.rank ? 'area ' + s.rank : 'this spot';
    const caution = d.caution ? 'Verify the signal first. ' : '';
    const reason =
      f.water > 0.19
        ? 'water'
        : f.crop > 0.31
          ? 'crop'
          : f.tree > 0.4
            ? 'tree'
            : f.built > 0.53
              ? 'dense'
              : f.gains > 0.024
                ? 'recent'
                : f.eligible > 0.58
                  ? 'edge'
                  : 'mixed';
    const text = {
      neighborhood: {
        water:
          'Water is close to ' +
          area +
          '. Check current flood maps and the routes across it before comparing commutes.',
        crop:
          'Much of ' +
          area +
          ' is mapped as cropland. Check approved subdivisions and road access before assuming housing is coming.',
        tree: 'Check the local park and conservation map around ' + area + '. Tree cover may be protected.',
        dense:
          'Look for infill around ' +
          area +
          '. Compare recent permits and peak-hour traffic on the streets you’d use.',
        recent: 'Compare a recent weekday drive past ' + area + ' with the latest roadwork and school plans.',
        edge:
          'Check whether water, sewer and transit service actually reach ' +
          area +
          ' before counting on new neighborhoods.',
        mixed:
          'Check permits around ' +
          area +
          ' and try the commute at rush hour. New pavement could be roads or warehouses.',
      },
      business: {
        water:
          'Check how many people can actually reach ' +
          area +
          ' in ten minutes. The water can split the local customer base.',
        crop:
          'Check for approved changes in land use around ' +
          area +
          ' before counting farms as potential customers.',
        tree: 'Check access and land-use restrictions around ' + area + ' before counting on passing traffic.',
        dense:
          'Count foot traffic and nearby competitors in ' +
          area +
          '. Added built cover here could be infill or a parking lot.',
        recent:
          'Compare weekday traffic and occupied storefronts in ' +
          area +
          ' with an established district. Paving can precede demand.',
        edge:
          'Look for occupied homes and traffic counts around ' +
          area +
          '. Open land alone tells you little about customers.',
        mixed:
          'Compare business openings and traffic counts near ' +
          area +
          ' with the next pin before estimating demand.',
      },
      city: {
        water:
          'Overlay floodplain and drainage maps near ' +
          area +
          ' before investigating growth or infrastructure capacity.',
        crop: 'Compare agricultural preservation boundaries and subdivision approvals around ' + area + '.',
        tree:
          'Compare tree protections and proposed transport routes near ' + area + ' with the satellite images.',
        dense:
          'Check infill permits and transit capacity in ' +
          area +
          ' before interpreting the signal as outward expansion.',
        recent:
          'Check whether street and drainage upgrades in ' + area + ' line up with the latest mapped change.',
        edge: 'Compare utility extensions and legally approved development boundaries around ' + area + '.',
        mixed:
          'Compare recent permits, street access and sewer capacity around ' +
          area +
          ' with the next strongest signal.',
      },
    };
    return caution + text[focus][reason];
  }
  function advice(d, s) {
    return (
      '<section class="advice"><div class="checkHead"><strong>What to check</strong>' +
      '<select id="growthLens" aria-label="Who is this for?">' +
      Object.entries(lensLabels)
        .map(
          ([value, name]) =>
            '<option value="' + value + '" ' + (focus === value ? 'selected' : '') + '>' + name + '</option>',
        )
        .join('') +
      '</select></div><p id="areaAdvice">' +
      esc(checks(d, s)) +
      '</p></section>'
    );
  }
  function recentPhrase(d) {
    return d.growth < 24
      ? 'No clear recent direction'
      : d.recent.name === 'Mixed'
        ? 'Recent gains were spread out'
        : 'Recent gains led ' + d.recent.name.toLowerCase();
  }
  function compass(d) {
    if (!d.sites.length) return '';
    const values = d.outlook.values,
      peak = Math.max(0.01, ...values);
    function at(a, r) {
      return [49 + Math.sin(a) * r, 49 - Math.cos(a) * r].map((n) => n.toFixed(2)).join(' ');
    }
    const wedges = values
      .map((v, i) => {
        const a = (Math.PI * i) / 4,
          r = 6 + Math.sqrt(v / peak) * 27;
        return (
          '<path d="M49 49L' +
          at(a - 0.352, r) +
          'A' +
          r +
          ' ' +
          r +
          ' 0 0 1 ' +
          at(a + 0.352, r) +
          'Z" fill="' +
          (d.outlook.name !== 'Mixed' && d.outlook.key === i ? '#5731c9' : '#ab95ef') +
          '"><title>' +
          names[i] +
          ' · ' +
          pct(v) +
          '</title></path>'
        );
      })
      .join('');
    return (
      '<button id="directions" title="Compare all eight directions" aria-label="Compare growth in all eight directions"><svg viewBox="0 0 98 98" aria-hidden="true">' +
      '<circle cx="49" cy="49" r="34" fill="#f4f1ff" stroke="#e5dcfc" stroke-width="1"/>' +
      wedges +
      '<circle cx="49" cy="49" r="4.1" stroke="white" stroke-width="1.7" fill="#172d47"/>' +
      '<g font-size="10.5" font-weight="690" fill="#3c4a64" text-anchor="middle"><text x="49" y="11">N</text><text x="91" y="53">E</text><text x="49" y="95">S</text><text x="6" y="53">W</text></g></svg></button>'
    );
  }
  function compareDirections() {
    const d = data;
    dialog(
      'Which way is growth moving?',
      '<div class="outlookMethod"><p>The circle extends about ' +
        km(d.n * 0.02) +
        ' from your pin. The two columns show how the recent gains and future signal split across directions. Each adds up to about 100%.</p>' +
        '<div class="sectorTable"><b>Direction</b><b>2024–25 gains</b><b>2027–28 signal</b>' +
        names
          .map(
            (name, i) =>
              '<b>' +
              name +
              '</b>' +
              [d.recent, d.outlook]
                .map(
                  (v, j) =>
                    '<div><i class="' +
                    (j ? 'violet' : 'teal') +
                    '" style="width:' +
                    v.values[i] * 100 +
                    '%"></i><span>' +
                    pct(v.values[i]) +
                    '</span></div>',
                )
                .join(''),
          )
          .join('') +
        '</div><p>A larger slice means more of the overall signal. It can also reflect having more open land. Check the local replay and recent imagery before drawing conclusions. The numbered areas can fall outside the circle, toward the corners of the square.</p></div>',
    );
  }
  function headline(d) {
    const show = d.sites.length > 0;
    const signal = show
      ? d.outlook.name === 'Mixed'
        ? 'Several growth areas'
        : d.outlook.name + ' stands out'
      : 'No clear growth signal';
    const detail = !show
      ? ''
      : (d.outlook.name === 'Mixed'
          ? d.outlook.lead >= 0.18
            ? names[d.outlook.key] + ' and ' + names[d.outlook.runner].toLowerCase() + ' are close.'
            : 'No single direction leads.'
          : whole(d.outlook.lead) +
            ' of the model’s signal lies ' +
            d.outlook.name.toLowerCase() +
            ' of the pin.') +
        ' ' +
        recentPhrase(d)
          .toLowerCase()
          .replace(/^./, (v) => v.toUpperCase()) +
        '.';
    const start = d.timeline.counts[0] / d.timeline.valid,
      end = d.timeline.counts[8] / d.timeline.valid;
    return (
      '<div class="growthLead summaryLead"><div><small>2027–28 scenario</small><h3>' +
      signal +
      '</h3>' +
      (detail ? '<p>' + detail + '</p>' : '') +
      '</div>' +
      compass(d) +
      '</div>' +
      '<div class="pastDelta"><span>Built cover · 2017 → 2025</span><b>' +
      pct(start) +
      ' → ' +
      pct(end) +
      '</b></div>'
    );
  }
  function explain(d) {
    if (!d.sites.length) return '';
    const now = d.growth / Math.max(1, d.recentValid),
      then = d.earlier / Math.max(1, d.earlierValid);
    const s = now > then + 0.001 ? 'rose' : now < then - 0.001 ? 'fell' : 'was similar';
    return (
      '<p class="trendNote">The share of samples newly mapped as built ' +
      s +
      ' (' +
      pct(then) +
      ' in 2021–22, ' +
      pct(now) +
      ' in 2024–25). Each period is compared with the prior two years.</p>'
    );
  }
  function siteList(d) {
    if (!d.sites.length) return '';
    return (
      '<div class="siteList"><div class="siteListHead"><strong>Areas to watch</strong><small>From the pin</small></div>' +
      d.sites
        .map(
          (s, i) =>
            '<button data-site="' +
            i +
            '" aria-pressed="' +
            (i === activeIndex) +
            '"><i>' +
            (i + 1) +
            '</i><b>' +
            s.name +
            '</b><span>' +
            km(s.distance) +
            '</span>' +
            svg('next') +
            '</button>',
        )
        .join('') +
      '</div>'
    );
  }
  function warning(d) {
    return d.warning ? '<p class="areaWarning">' + svg('info') + '<span>' + esc(d.warning) + '</span></p>' : '';
  }
  function spotDetails(d, s) {
    const f = cell(s),
      rank = d.rank[s.i];
    const label = s.rank ? 'Area ' + s.rank + ' · ' + bearingText(s) : 'Selected point';
    const title = !rank
      ? 'Outside the ranking'
      : rank >= 91
        ? 'Top 10% of ranked cells'
        : 'Top ' + (101 - rank) + '% of ranked cells';
    const position = coordinate([s.lon, s.lat], 4);
    const testResult =
      (d.test.found[s.i] ? 'Selected by the earlier model. ' : 'Outside the earlier picks. ') +
      (d.test.actual[s.i] ? d.test.actual[s.i] + ' local gain samples.' : 'No scored gains in this cell.');
    const detail = mode === 'test' ? testResult : mode === 'past' ? 'Recent change near this point' : title;
    return (
      '<section class="spotDetails"><div><b>' +
      esc(label) +
      '</b><button id="clearSpot" aria-label="Close area">' +
      svg('close') +
      '</button></div>' +
      '<p>' +
      detail +
      '</p><small>' +
      esc(position) +
      '</small>' +
      '<dl><div><dt>Built</dt><dd>' +
      pct(f.built) +
      '</dd></div><div><dt>Newly built</dt><dd>' +
      pct(f.gains) +
      '</dd></div><div><dt>Candidate land</dt><dd>' +
      pct(f.eligible) +
      '</dd></div></dl>' +
      '<small>2024–25 · ' +
      (s.rank ? 'Around this pin, ~' + s.area.toFixed(1) + ' km²' : 'In the ~320 m cell') +
      '</small>' +
      '<button id="growthScan">' +
      svg('layers') +
      'Compare satellite images here</button>' +
      '<a class="localSource spotGuide" href="https://www.google.com/maps/search/?api=1&amp;query=' +
      encodeURIComponent(s.lat.toFixed(6) + ',' + s.lon.toFixed(6)) +
      '" target="_blank" rel="noreferrer">' +
      svg('open') +
      'See nearby streets on Google Maps</a></section>'
    );
  }
  function nextView(d, s) {
    return (
      (s ? spotDetails(d, s) : headline(d)) +
      warning(d) +
      (s || d.sites.length ? advice(d, s || d.sites[0]) : '') +
      siteList(d) +
      '<div id="countyData"></div>' +
      '<div id="localRecords">' +
      recordView() +
      '</div>' +
      '<button class="toHistory" id="historyLink">' +
      chart(d) +
      pre('See all nine years') +
      '</button>' +
      explain(d) +
      '<button class="contextLink" id="testLink">' +
      pre('How well did it work here?') +
      '</button>' +
      '<p class="trendNote">Purple marks candidates in the highest-ranked tenth. Teal shows gains from 2022–23 to 2024–25. Tap the map to inspect. These are scenarios. Confirm actual projects locally.</p>'
    );
  }
  function pre(label) {
    return '<span>' + label + '</span>' + svg('next');
  }
  function yearControls(d) {
    const t = d.timeline;
    return (
      '<div class="historyTop"><div><small>Annual maps</small><h3 id="growthYearText">' +
      (bodyYear < 0 ? 'Lasting change' : d.years[bodyYear]) +
      '</h3></div><button id="growthReset" aria-pressed="' +
      (bodyYear < 0) +
      '">Gain &amp; loss</button></div>' +
      '<div id="growthChart">' +
      chart(d, true) +
      '</div>' +
      '<div class="yearControls"><button id="growthPlay" aria-label="Play annual map">' +
      svg('play') +
      '</button><input id="growthYear" aria-label="Built cover year" type="range" min="2017" max="2025" step="1" value="' +
      (bodyYear < 0 ? 2025 : d.years[bodyYear]) +
      '"></div>' +
      '<p id="yearStatement"></p><div class="compareCounts"><div><b>' +
      pct(t.newBuilt / t.valid) +
      '</b><small>Built gain</small></div><div><b>' +
      pct(t.lost / t.valid) +
      '</b><small>Built loss</small></div><div><b>' +
      whole(t.fraction) +
      '</b><small>Coverage</small></div></div>' +
      '<p class="trendNote">Gain and loss compare 2017–18 with 2024–25. The classification has to agree both years at each end. Changes can reflect roads, roofs, parking or classification errors.</p>' +
      explain(d)
    );
  }
  function paintYear(year, refresh = true) {
    bodyYear = year;
    const d = data,
      t = d.timeline;
    $('growthYearText').textContent = year < 0 ? 'Lasting change' : d.years[year];
    $('growthChart').innerHTML = chart(d, true);
    if (year >= 0) $('growthYear').value = d.years[year];
    $('growthYear').setAttribute('aria-valuetext', year < 0 ? 'Showing lasting change' : d.years[year]);
    active('growthReset', year < 0);
    $('yearStatement').textContent =
      year < 0
        ? 'Built cover changed by ' + delta((t.counts[8] - t.counts[0]) / t.valid) + ' between 2017 and 2025.'
        : pct(t.counts[year] / t.valid) +
          ' of comparable samples were mapped as built in ' +
          d.years[year] +
          '.';
    if (refresh) paintMap();
  }
  function bindHistory() {
    paintYear(bodyYear, false);
    $('growthYear').oninput = (e) => {
      stopPlaying();
      paintYear(+e.target.value - 2017);
    };
    on('growthReset', () => {
      stopPlaying();
      paintYear(-1);
    });
    on('growthPlay', () => {
      if (playTimer) {
        stopPlaying();
        return;
      }
      paintYear((bodyYear + 1) % 9);
      $('growthPlay').innerHTML = svg('pause');
      $('growthPlay').setAttribute('aria-label', 'Pause annual map');
      playTimer = setInterval(() => {
        if (!shown || mode !== 'past' || bodyYear >= 8) {
          stopPlaying();
          return;
        }
        paintYear(bodyYear + 1);
        if (bodyYear === 8) stopPlaying();
      }, 980);
    });
  }

  function bars(d) {
    const { metric: m, edge, momentum } = d.test;
    if (!m.total) return '<p>There were no lasting gains on comparable candidate land to score here.</p>';
    return (
      '<div class="testBars">' +
      [
        ['AI model', m.capture, 'violet'],
        ['Recent growth', momentum, 'teal'],
        ['Existing urban edge', edge, 'marine'],
      ]
        .map(
          ([label, v, color]) =>
            '<div><div><span>' +
            label +
            '</span><b>' +
            pct(v) +
            '</b></div><div class="testTrack"><i style="width:' +
            100 * v +
            '%" class="' +
            color +
            '"></i></div></div>',
        )
        .join('') +
      '</div>'
    );
  }
  function testView(d) {
    const m = d.test.metric;
    return (
      '<div class="growthLead"><small>2019–22 inputs · 2024–25 test</small><h3>' +
      (m.total ? pct(m.capture) + ' of gains captured' : 'Too little change') +
      '</h3>' +
      '<p>With local maps through 2022 as input, the model picked ' +
      m.k.toLocaleString('en-US') +
      ' of ' +
      m.cells.toLocaleString('en-US') +
      ' eligible cells in this square.</p></div>' +
      bars(d) +
      (m.total
        ? '<p class="testSummary">The highest-ranked tenth contained <b>' +
          m.hits.toLocaleString('en-US') +
          ' of ' +
          m.total.toLocaleString('en-US') +
          '</b> later gain samples on candidate land. Each method gets the same number of picks.</p>'
        : '') +
      warning(d) +
      '<div class="testKey"><p><i class="teal"></i>Hit · Later gains within a pick</p><p><i class="amber"></i>Miss · Later gains elsewhere</p><p><i class="violet"></i>Picked cell · May have stayed unchanged</p></div>' +
      '<p class="trendNote">This measures how much mapped growth fell inside the picks. It cannot tell you the chance of construction. This retrospective replay may overlap training areas. The model was built later.</p>' +
      '<button class="contextLink" id="showTrials">' +
      pre('See the 24 held-out cities') +
      '</button>'
    );
  }
  async function trials() {
    dialog('Results by city', '<div id="cityResults">Opening the published test…</div>', true);
    try {
      const x = await fetch('growth-test.json?v=4').then((r) => r.json());
      if (!$('cityResults')) return;
      $('cityResults').innerHTML =
        '<p>Each method picked the highest-ranked tenth of eligible cells using 2019–22 maps. These percentages show the share of 2024–25 gain samples inside those picks. Each city counts once in the average.</p>' +
        '<div class="resultsScroll"><table><thead><tr><th>Area</th><th>AI</th><th>Recent</th><th>Edge</th><th>Gains</th></tr></thead><tbody>' +
        [
          ['Mean', x.score.mean, x.momentum.mean, x.edge.mean, null],
          ...x.cities.map((c) => [c.city, c.capture, c.momentum, c.edge, c.total]),
        ]
          .map(
            ([city, a, b, c, n]) =>
              '<tr><th scope="row">' +
              esc(city) +
              '</th>' +
              [a, b, c]
                .map((v) => '<td>' + (v === Math.max(a, b, c) ? '<b>' + pct(v) + '</b>' : pct(v)) + '</td>')
                .join('') +
              '<td>' +
              (n == null ? '' : n.toLocaleString('en-US')) +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table></div><p>All 24 areas were separate from the 55 training and 12 validation areas. A small number of gains can make percentages swing. <a href="growth-test.json" target="_blank" rel="noreferrer">Download the full results</a></p>';
    } catch {
      if ($('cityResults')) $('cityResults').textContent = 'Could not open the test results. Try again later.';
    }
  }
  function method() {
    const d = data;
    dialog(
      'How to read this map',
      '<div class="outlookMethod"><p><b>Your selection</b> is a ' +
        size(d.n) +
        ' km square centered on ' +
        esc(coordinate([p.lon, p.lat])) +
        '. It can cross city limits. ' +
        whole(d.timeline.fraction) +
        ' of samples have comparable data for all nine years.</p>' +
        '<h3>What changed?</h3><p>ARGUS samples the 40 m overview of 10 m annual land-cover maps from 2017–2025. “Built” includes roads, buildings and other hard surfaces. Matching two consecutive maps at each end filters out some short-lived changes. Map revisions and classification errors can still create apparent gains or losses.</p>' +
        '<h3>What might come next?</h3><p>A model trained on 55 study areas combines 60 features in 125 boosted decision trees. For each ~320 m cell it considers recent changes, nearby development, distance from growth and remaining land cover. It ranks where mapped cover could change from non-built in 2022–25 to built in both 2027 and 2028.</p>' +
        '<p>The model needs stable candidate land. This excludes water, snow and previously built samples. Purple shows top-decile cells, darkest on candidate land. Numbered pins highlight up to three separated clusters. Directions sum the model signal within a circle around your pin. A leading sector needs at least 18% of the signal and a lead of four percentage points.</p>' +
        '<h3>How much should I trust it?</h3><p>In 24 held-out areas, the top tenth captured 32.4% of later mapped gains on average, versus 26.1% for following recent growth. This was a geographic holdout. The training labels run through 2023 and model selection used separate cities through 2025. The test replays older inputs with a model built later.</p>' +
        '<p>For covered U.S. counties, compare new privately owned housing units authorized in January through October of each year. County figures include imputed estimates and follow the selected point. The viewer withholds close boundary calls and omits percentage comparisons for small or heavily imputed totals. Full calendar years are shown separately.</p>' +
        '<p>Area suggestions use land-cover rules. The housing note also considers building size and permit counts. The model uses no permit, zoning, price or population data. An optional city check in Austin, Chicago and Seattle requests aggregate counts of new-building permit records in 0.004° cells. Dots represent groups, with larger dots for more records. A permit direction needs at least 20 records inside the central circle. The satellite model never sees those records. The colors are relative ranks within your square. They do not confirm approved construction, street-level changes or future values.</p>' +
        '<p>' +
        source +
        ' · CC BY 4.0 · ' +
        (d.bundled ? 'Bundled annual samples' : 'Fetched annual samples') +
        ' · ' +
        esc(d.tiles.join(', ')) +
        '</p>' +
        '<p><a href="https://github.com/Porspective/argus/blob/main/OUTLOOK.md" target="_blank" rel="noreferrer">Model and evaluation</a> · <a href="growth-test.json" target="_blank" rel="noreferrer">Results by city</a></p></div>',
    );
  }
  async function geoExport() {
    const d = data,
      saved = homeTask;
    if (saved?.ready && !saved.report)
      await Promise.race([saved.ready, new Promise((resolve) => setTimeout(resolve, 1800))]);
    if (!shown || data !== d || saved !== homeTask) return;
    const features = [];
    function point(lon, lat, properties) {
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });
    }
    point(p.lon, p.lat, {
      kind: 'search',
      place: p.place,
      width_km: +size(d.n),
      scope: 'Square centered at the selected point',
      recent: d.growth >= 24 ? d.recent.name : null,
      direction: d.sites.length ? d.outlook.name : null,
      local_capture: d.test.metric.capture,
      comparison: d.test.momentum,
      warning: d.warning || null,
    });
    for (const s of d.sites)
      point(s.lon, s.lat, {
        kind: 'area',
        ...s.stats,
        number: s.rank,
        direction: s.name,
        distance_km: s.distance,
        area_km2: s.area,
        review: checks(d, s),
      });
    for (let i = 0; i < d.w * d.w; i++) {
      if (!d.rank[i] && !d.test.found[i] && !d.test.actual[i]) continue;
      const xy = Cover.point(d.grid, ((i % d.w) + 0.5) * 8, (Math.floor(i / d.w) + 0.5) * 8);
      point(...xy, {
        kind: 'cell_center',
        rank_band: d.rank[i] || null,
        picked_2027_28: !!d.high[i],
        built_2024_25: d.built[i],
        recent_gain: d.gain[i],
        candidate: d.open[i],
        picked_replay: !!d.test.found[i],
        replay_observed_gains: d.test.actual[i],
      });
    }
    const set = {
      type: 'FeatureCollection',
      name: 'ARGUS growth scenario',
      attribution:
        'Impact Observatory, Microsoft and Esri annual land cover (CC BY 4.0). https://registry.opendata.aws/io-lulc/',
      notes:
        'Areas and samples are approximate. 100 is the highest rank band and is not a probability. Cell centers represent ~320 m cells. Candidate land may be protected. Check local records.',
      history: d.years.map((year, i) => ({ year, built_fraction: d.timeline.counts[i] / d.timeline.valid })),
      local_test: { ...d.test.metric, edge: d.test.edge, recent: d.test.momentum },
      features,
    };
    if (saved?.report?.fips)
      set.housing = { ...saved.report, pin: { lat: saved.lat, lon: saved.lon, where: saved.where } };
    if (civic)
      set.permits = {
        provider: cityURL(civic.source),
        period: 'Jan-Nov',
        years: [2024, 2025, 2026],
        newConstruction: civic.totals,
        nearAreas2026: civic.near2026,
        scope: 'City data within this square. Approximate grid centers. Counts include unbuilt permits.',
      };
    const url = URL.createObjectURL(new Blob([JSON.stringify(set)], { type: 'application/geo+json' }));
    const a = document.createElement('a');
    a.download = 'ARGUS-outlook-' + p.lat.toFixed(4) + '-' + p.lon.toFixed(4) + '.geojson';
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function renderMain() {
    if (!data || !shown) return;
    stopPlaying();
    const d = data;
    const s = chosen || d.sites[activeIndex];
    for (const a of pane.querySelectorAll('[data-mode]'))
      a.setAttribute('aria-pressed', a.dataset.mode === mode);
    const body = $('growthBody');
    body.innerHTML =
      (mode === 'next'
        ? nextView(d, s)
        : (s ? spotDetails(d, s) : '') + (mode === 'past' ? yearControls(d) : testView(d))) +
      '<footer class="growthFoot"><div><button id="growthHow">' +
      svg('info') +
      'Method</button><button id="growthExport">' +
      svg('download') +
      'GeoJSON</button></div>' +
      '<small>' +
      size(d.n) +
      ' km square · ' +
      source +
      ' · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></small></footer>';
    body.scrollTop = 0;
    loadHomes(s);
    updateHash(link());
    if (s) {
      on('clearSpot', () => {
        chosen = null;
        activeIndex = -1;
        renderMain();
        paintMap();
        fit();
      });
      on('growthScan', () => {
        const point = {
          place: (s.rank ? 'Area ' + s.rank : 'Point') + ' near ' + p.place,
          country: coordinate([s.lon, s.lat]),
          lat: s.lat,
          lon: s.lon,
          size: 512,
          zoom: 13.5,
          month: p.month || 4,
        };
        api.inspect(point);
      });
    }
    if (mode === 'next') {
      bindRecords();
      for (const a of body.querySelectorAll('[data-site]')) a.onclick = () => pickSite(+a.dataset.site, true);
      if ($('directions')) on('directions', compareDirections);
      if ($('growthLens'))
        $('growthLens').onchange = (e) => {
          focus = e.target.value;
          updateHash(link());
          $('areaAdvice').textContent = checks(d, s || d.sites[0]);
          if ($('housingTip') && homeTask?.report) $('housingTip').textContent = homeAdvice(homeTask.report);
        };
      on('historyLink', () => setMode('past'));
      on('testLink', () => setMode('test'));
    } else if (mode === 'past') bindHistory();
    else on('showTrials', trials);
    on('growthHow', method);
    on('growthExport', geoExport);
  }
  return {
    settings: () => ({ width: n, mode }),
    opened,
    attach,
    clear,
    dismiss,
    start,
    preview,
    inspect,
    fit,
    measure,
  };
})();
