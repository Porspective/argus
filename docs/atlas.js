'use strict';
const Atlas = (() => {
  const studies = {
    nyc: {
      key: 'nyc',
      place: 'Little Island',
      country: 'Manhattan, New York',
      lat: 40.741791,
      lon: -74.010358,
      zoom: 12.8,
      size: 896,
      dates: ['2019-05-31', '2025-06-25'],
      month: 4,
    },
    berlin: {
      key: 'berlin',
      place: 'Grünheide',
      country: 'Brandenburg, Germany',
      lat: 52.396399,
      lon: 13.791836,
      zoom: 11.6,
      size: 896,
      dates: ['2019-04-19', '2025-04-02'],
      month: 4,
    },
    hk: {
      key: 'hk',
      place: 'Hong Kong',
      country: 'Chek Lap Kok',
      lat: 22.325789,
      lon: 113.911755,
      zoom: 11.5,
      size: 896,
      dates: ['2019-12-01', '2025-12-09'],
      month: 10,
    },
    austin: {
      key: 'austin',
      place: 'Austin',
      country: 'Texas, United States',
      lat: 30.223973,
      lon: -97.614798,
      zoom: 11.9,
      size: 896,
      dates: ['2019-06-19', '2025-05-20'],
      month: 4,
    },
    norman: {
      key: 'norman',
      place: 'Norman',
      country: 'Oklahoma, United States',
      lat: 35.241055,
      lon: -97.479505,
      zoom: 12,
      size: 896,
      dates: ['2019-04-20', '2025-04-10'],
      month: 4,
    },
    vegas: {
      key: 'vegas',
      place: 'Las Vegas',
      country: 'Nevada, United States',
      lat: 36.098962,
      lon: -115.170121,
      zoom: 12.4,
      size: 896,
      dates: ['2019-06-20', '2025-05-19'],
      month: 4,
    },
    phoenix: {
      key: 'phoenix',
      place: 'West Valley',
      country: 'Phoenix, Arizona',
      lat: 33.52075,
      lon: -112.429948,
      zoom: 11.7,
      size: 1024,
      dates: ['2019-03-29', '2025-02-25'],
      month: 1,
    },
  };
  let lastWidth = innerWidth,
    deck,
    boot,
    activePlace,
    results = [],
    highlighted = -1,
    queryJob,
    lastScene,
    lastPosition,
    targetKey,
    cityList,
    localPromise,
    statusTimer;
  const input = $('where'),
    dock = $('searchDock'),
    panel = $('selection');
  const exploring = () => document.body.dataset.view === 'explore';
  const worldCoord = (p) => [p.lon, p.lat];
  const sleepInView = () => document.body.classList.contains('choosing');
  const nameOf = (p) => (p.key === 'nyc' ? 'Little Island' : p.place);
  function status(text) {
    $('mapStatus').textContent = text;
    $('mapStatus').hidden = !text;
    clearTimeout(statusTimer);
    if (text) statusTimer = setTimeout(() => status(''), 8000);
  }
  function measure(engine) {
    if (!engine || !activePlace || !exploring()) return;
    if (Outlook.opened()) Outlook.measure(engine);
    const mark = $('mapMark');
    const point = engine.project(activePlace);
    mark.style.left = point.x + 'px';
    mark.style.top = point.y + 'px';
    mark.hidden = Outlook.opened();
    const [lon, lat] = engine.center();
    const scale = (40075016.69 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** engine.zoom());
    const sizes = [
      1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000,
      1000000, 2000000,
    ];
    const metres = sizes.filter((n) => n / scale < 104).at(-1) || 1;
    $('paperScale').style.width = metres / scale + 'px';
    $('paperScale').textContent = metres >= 1000 ? metres / 1000 + ' km' : metres + ' m';
    const far =
      point.x < 30 ||
      point.y < 85 ||
      point.x > innerWidth - 18 ||
      point.y > innerHeight - 75 ||
      Math.hypot(point.x - innerWidth / 2, point.y - innerHeight / 2) > Math.max(230, innerWidth * 0.24);
    $('centerScan').hidden = $('crosshair').hidden =
      Outlook.opened() ||
      !far ||
      sleepInView() ||
      (phone() && !panel.hidden && panel.getBoundingClientRect().top < innerHeight / 2 + 30);
    $('resume').hidden = Outlook.opened() || !lastScene || !panel.hidden || far;
    const field = $('footprint');
    if (field) {
      const size =
        (((Number($('mapWidth')?.value || 768) * 10) / scale) * Math.cos((lat * Math.PI) / 180)) /
        Math.cos((activePlace.lat * Math.PI) / 180);
      field.style.width = size + 'px';
      field.style.height = size + 'px';
      field.hidden =
        !!activePlace.key || panel.hidden || size > Math.min(innerWidth, innerHeight) * 1.9 || size < 16;
    }
  }
  function initMap(p) {
    if (boot) return;
    $('locator').hidden = false;
    boot = Geography.create(p, {
      status,
      move: measure,
      point: (target) => {
        if (!Outlook.inspect(target)) select(target);
      },
      ready(engine) {
        $('locator').hidden = true;
        measure(engine);
      },
    })
      .then((engine) => {
        deck = engine;
        if (Outlook.opened()) Outlook.fit(false);
        $('locator').hidden = true;
        if (activePlace !== p && !Outlook.opened()) deck.aim(activePlace, false);
        measure(deck);
      })
      .catch(() => {
        boot = null;
        $('locator').innerHTML = '<span>Map unavailable. Search for a location or open Explore.</span>';
        $('locator').hidden = false;
      });
  }
  function closeSearch() {
    queryJob?.abort();
    $('resultsBox').hidden = true;
    document.body.classList.remove('choosing');
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    highlighted = -1;
    measure(deck);
  }
  function phone() {
    return innerWidth <= 760;
  }
  const readablePlace = (p) => p.country || coordinate(worldCoord(p));
  function savedAt(p) {
    return savedAreas().some((r) => Math.abs(r.lon - p.lon) < 0.00001 && Math.abs(r.lat - p.lat) < 0.00001);
  }
  function saveArea() {
    const p = activePlace,
      saved = savedAt(p);
    const list = savedAreas().filter(
      (r) => Math.abs(r.lon - p.lon) >= 0.00001 || Math.abs(r.lat - p.lat) >= 0.00001,
    );
    if (!saved) {
      if (list.length >= 50) return toast('Remove an area from Explore to save another.');
      list.unshift({
        place: p.place,
        country: readablePlace(p),
        lon: p.lon,
        lat: p.lat,
        size: +($('mapWidth')?.value || 768),
      });
    }
    try {
      localStorage.setItem('argus.areas.v1', JSON.stringify(list));
    } catch (_) {
      toast('Saved places are blocked in this browser.');
      return;
    }
    markSaved();
    toast(saved ? 'Removed from saved areas' : 'Saved in Explore on this device');
  }
  function markSaved() {
    const yes = savedAt(activePlace);
    active('remember', yes);
    $('remember').title = yes ? 'Remove from saved areas' : 'Save this area';
    $('remember').setAttribute('aria-label', $('remember').title);
  }
  const shortTitle = (p) => (p.place.length > 54 ? p.place.slice(0, 53) + '…' : p.place);
  function buildCard() {
    const p = activePlace;
    if (!p) return;
    const k = p.key,
      s = k && cityDefs[k];
    const ready = !!s;
    $('pointText').textContent = shortTitle(p);
    $('pointText').title = 'Show ' + nameOf(p);
    panel.className = ready ? 'exampleCard' : 'scanCard';
    panel.hidden = false;
    const chips = ready
      ? '<div class="pairCard">' +
        ['early', 'later']
          .map(
            (t, i) =>
              '<div><img alt="Satellite image of ' +
              esc(p.place) +
              ' in ' +
              (i ? '2025' : '2019') +
              '" src="data/' +
              k +
              '/' +
              t +
              '.jpg"><span>' +
              (i ? '2025' : '2019') +
              '</span></div>',
          )
          .join('') +
        '<i>' +
        svg('arrow') +
        '</i></div>'
      : '';
    const desc =
      k === 'nyc'
        ? 'A park appeared in the Hudson River. Follow its construction across seven satellite images.'
        : s?.text;
    panel.innerHTML =
      '<div class="cardInner"><div class="eyebrow">' +
      '<button id="growthOpen" title="See where the city could grow next">' +
      svg('trend') +
      'AI growth outlook' +
      svg('next') +
      '</button>' +
      '<div><button id="remember">' +
      svg('book') +
      '</button><button id="hidePlace" aria-label="Close place" title="Close place">' +
      svg('close') +
      '</button></div></div>' +
      '<div class="placeNames"><h1>' +
      esc(shortTitle(p)) +
      '</h1><p>' +
      esc(readablePlace(p)) +
      '</p></div>' +
      (ready
        ? chips + '<p class="lede">' + esc(desc) + '</p>'
        : (readablePlace(p) === coordinate(worldCoord(p))
            ? ''
            : '<div class="coords">' + coordinate(worldCoord(p)) + '</div>') +
          '<div class="rangePair">' +
          selects(yearsList(), 2019, 2025).replaceAll('firstYear', 'yearA').replaceAll('lastYear', 'yearB') +
          '</div>' +
          '<div class="scanOptions"><label>Season<select id="mapQuarter">' +
          seasons.map((s, i) => selectOpt(1 + i * 3, s, p.month || 4)).join('') +
          '</select></label><label>Width<select id="mapWidth">' +
          [512, 768, 1024, 2048]
            .map((n) => selectOpt(n, (n / 100).toFixed(2) + ' km', p.size === 896 ? 768 : p.size || 768))
            .join('') +
          '</select></label></div>' +
          '<p class="searchCaption">Compare the clearest available views from both years. Clouds can limit coverage.</p>') +
      '<button id="miniTrend" hidden></button>' +
      '<p role="alert" class="alert" id="scanWarning" hidden></p>' +
      '<div class="cardActions"><button id="startHere" class="primary">' +
      svg(ready ? 'split' : 'cross') +
      (ready ? 'Compare images' : 'Scan this area') +
      svg('arrow') +
      '</button>' +
      '<button id="tuneMap" title="More date and area options" aria-label="More scan options">' +
      svg('tune') +
      '</button></div></div>';
    markSaved();
    on('remember', saveArea);
    on('growthOpen', () => Outlook.start());
    on('hidePlace', () => {
      panel.hidden = true;
      measure(deck);
    });
    on('tuneMap', () =>
      newDialog({
        ...p,
        size: +($('mapWidth')?.value || 768),
        month: +($('mapQuarter')?.value || p.month || 4),
        years: [+($('yearA')?.value || 2019), +($('yearB')?.value || 2025)],
      }),
    );
    if (!ready)
      $('mapWidth').onchange = () => {
        $('selection').querySelector('.searchCaption').textContent =
          +$('mapWidth').value === 2048
            ? 'Wide scan · up to 140 MB. Desktop recommended.'
            : 'Compare the clearest available views from both years. Clouds can limit coverage.';
        measure(deck);
      };
    on('startHere', () => {
      if (ready) {
        updateHash(k);
        loadExample(k);
        return;
      }
      const error = (t) => {
        $('scanWarning').textContent = t;
        $('scanWarning').hidden = false;
      };
      const a = +$('yearA').value,
        b = +$('yearB').value,
        month = +$('mapQuarter').value;
      if (a >= b) return error('Pick an earlier year for Before.');
      if (Date.UTC(b, month - 1) > Date.now()) return error('Choose a quarter that has started.');
      if (p.lat > 83 || p.lat < -79 || Math.abs(p.lon) >= 179.9)
        return error('Select land between 79° S and 83° N, clear of the date line.');
      runRemote(
        {
          lat: p.lat,
          lon: p.lon,
          years: [a, b],
          month,
          size: +$('mapWidth').value,
          snap: false,
          recent: false,
        },
        p,
      );
    });
    panel.querySelector('.placeNames').title = [shortTitle(p), readablePlace(p)].join(', ');
    panel.querySelector('.cardInner').scrollTop = 0;
  }

  function select(p, animate = true, write = true) {
    if (!p || !Geography.within(worldCoord(p))) return;
    const follow = Outlook.opened() && write;
    const previous = Outlook.settings();
    Outlook.clear();
    closeSearch();
    stop();
    token++;
    input.blur();
    input.value = '';
    $('emptyQuery').hidden = true;
    document.body.dataset.view = 'explore';
    activePlace = p;
    buildCard();
    Outlook.attach(p, {
      deck: () => deck,
      restore: () => {
        panel.hidden = false;
        if (deck) {
          deck.aim(p);
          measure(deck);
        }
      },
      pick: (target) => {
        Outlook.clear();
        select(target, false);
      },
      inspect: (point) => {
        Outlook.clear();
        select(point, false);
        $('startHere').focus({ preventScroll: true });
      },
    });
    window.scrollTo(0, 0);
    if (!boot) initMap(p);
    if (deck) {
      deck.resize();
      deck.aim(p, animate);
      measure(deck);
    }
    if (write) updateHash('map=' + p.lat.toFixed(6) + ',' + p.lon.toFixed(6) + (p.key ? '&at=' + p.key : ''));
    if (follow) Outlook.start(previous.width, previous.mode);
    else if (write && !p.key) Outlook.preview();
  }
  function open(raw) {
    closeModal();
    cancelJob();
    token++;
    let p = studies.nyc;
    if (raw.startsWith('map=')) {
      const q = new URLSearchParams(raw);
      const coord = userPoint(q.get('map') || ''),
        k = q.get('at');
      if (Object.hasOwn(studies, k)) p = studies[k];
      else if (coord && Geography.within(worldCoord(coord))) p = { ...coord, place: 'Dropped pin', zoom: 13 };
    }
    const params = new URLSearchParams(raw);
    const next = params.get('growth');
    if (next && !p.key && params.get('name')) p = { ...p, place: params.get('name').slice(0, 58), exact: true };
    select(p, false, false);
    if (next && ['256', '512', '1024'].includes(next)) Outlook.start(+next, params.get('mode'), params);
  }
  function loading(key) {
    Outlook.dismiss();
    targetKey = key;
    closeSearch();
    document.body.dataset.view = 'review';
  }
  function review(s) {
    Outlook.dismiss();
    closeSearch();
    document.body.dataset.view = 'review';
    lastScene = s;
    targetKey = s.key;
    input.value = '';
    $('emptyQuery').hidden = true;
    $('newScan').disabled = false;
    $('resume').hidden = true;
  }
  function back() {
    const s = scene;
    cancelJob();
    token++;
    stop();
    lastPosition = s ? { ...view } : null;
    const p = s
      ? studies[s.key] || {
          lat: s.lat,
          lon: s.lon,
          place: s.info.place,
          country: s.info.country,
          zoom: 12.2,
          month: s.month,
          size: s.grid.size,
        }
      : activePlace || studies.nyc;
    select(p, false);
    if (s && !s.key) {
      $('yearA').value = year(s.a.meta.date);
      $('yearB').value = year(s.b.meta.date);
    }
  }
  function resume() {
    if (!lastScene) return;
    review(lastScene);
    updateHash(lastScene.key || 'custom');
    if (lastPosition) view = { ...lastPosition };
    requestAnimationFrame(() => {
      film();
      renderSide();
      repaint();
    });
  }
  function showResults(a, caption, loading = false) {
    $('resultsBox').hidden = false;
    document.body.classList.add('choosing');
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    results = a;
    highlighted = -1;
    $('matches').innerHTML = a
      .map(
        (p, i) =>
          '<button id="placeOpt' +
          i +
          '" type="button" role="option" tabindex="-1" aria-selected="false" data-result="' +
          i +
          '">' +
          (p.key
            ? '<img src="data/' + p.key + '/thumb.jpg" alt="">'
            : '<span class="pinGlyph">' + svg('pin') + '</span>') +
          '<span class="resultName"><b>' +
          esc(p.place) +
          '</b><small>' +
          esc(readablePlace(p)) +
          '</small></span>' +
          (p.key ? '<small class="shortcut">Compare</small>' : svg('next')) +
          '</button>',
      )
      .join('');
    $('searchFoot').textContent = caption;
    $('searchFoot').classList.toggle('busy', loading);
    for (const el of $('matches').children) el.onclick = () => select(a[+el.dataset.result]);
    $('matches').scrollTop = 0;
    measure(deck);
  }
  async function cities() {
    if (!localPromise)
      localPromise = Earth.asset('data/places.json')
        .then((a) => {
          cityList = a.map(Towns.prepare);
        })
        .catch(() => {
          localPromise = null;
        });
    return localPromise;
  }
  function nearby(v) {
    const q = normalized(v);
    if (!q) return [];
    const result = [];
    for (const p of Object.values(studies)) {
      // A study covers one site. For an entire city the city entry comes first.
      if (normalized(p.place + ' ' + p.country + ' ' + cityDefs[p.key].title).includes(q)) result.push(p);
    }
    const all = Towns.find(q, cityList);
    return [...all.filter((p) => p.exact), ...result, ...all.filter((p) => !p.exact)].slice(0, 7);
  }
  function previews() {
    return [
      ...savedAreas()
        .slice(0, 2)
        .map((p) => ({ ...p, zoom: 12.7 })),
      ...['berlin', 'hk', 'nyc', 'norman', 'austin', 'vegas', 'phoenix'].map((k) => studies[k]),
    ];
  }
  function typeahead() {
    queryJob?.abort();
    const q = input.value.trim();
    $('emptyQuery').hidden = !q;
    if (!q) {
      showResults(previews(), 'Search an address, city or landmark. Or paste latitude, longitude.');
      return;
    }
    const v = userPoint(q);
    if (v) {
      const valid = Geography.within(worldCoord(v));
      showResults(
        valid ? [{ ...v, place: 'Coordinates', zoom: 14 }] : [],
        valid ? 'Open these coordinates on the map.' : 'Use latitude, longitude within the map bounds.',
      );
      return;
    }
    showResults(nearby(q), 'Press Enter to search addresses and landmarks with Photon.');
    Promise.all([cities(), Towns.load(q)]).then(() => {
      if (input.value.trim() === q && !$('resultsBox').hidden && !queryJob)
        showResults(nearby(q), 'Press Enter to search addresses and landmarks with Photon.');
    });
  }
  function valueHasRegion(q, p) {
    return normalized(q).startsWith(normalized(p.place) + ' ');
  }
  async function submit(e) {
    e.preventDefault();
    if (highlighted !== -1 && results[highlighted]) {
      select(results[highlighted]);
      return;
    }
    const q = input.value.trim();
    if (!q) {
      find();
      return;
    }
    const point = userPoint(q);
    if (point) {
      if (Geography.within(worldCoord(point))) select({ ...point, place: 'Coordinates', zoom: 14 });
      else typeahead();
      return;
    }
    queryJob?.abort();
    const ctl = (queryJob = new AbortController());
    showResults(nearby(q), 'Looking up ' + q + '…', true);
    try {
      await Towns.load(q);
      if (ctl !== queryJob || ctl.signal.aborted) return;
      const local = nearby(q);
      const matches = local.filter((r) => r.exact);
      // An unambiguous town already has a known center. Only resolve ambiguous
      // names, addresses and landmarks through the network geocoder.
      if (matches.length === 1 && !/^\d+\s/.test(q)) {
        select(matches[0]);
        input.value = q;
        $('emptyQuery').hidden = false;
        lastAnswer = { q, all: local, local: true };
        return;
      }
      const rows = await Geography.lookup(q, ctl.signal);
      if (ctl !== queryJob || ctl.signal.aborted) return;
      const all = [
        ...rows,
        ...local.filter((p) => !rows.some((r) => Math.hypot(r.lon - p.lon, r.lat - p.lat) < 0.008)),
      ].slice(0, 8);
      if (!all.length) {
        showResults([], 'No matches. Try including the city or country, or drop a pin on the map.');
        return;
      }
      // The first map result appears immediately. The search field can reopen alternatives.
      const exact = local.find((r) => r.exact);
      if (
        exact &&
        (!rows[0] || Math.hypot(exact.lat - rows[0].lat, exact.lon - rows[0].lon) > 0.26) &&
        (local.filter((p) => p.exact).length === 1 || valueHasRegion(q, exact))
      ) {
        const duplicate = all.findIndex((p) => Math.hypot(p.lat - exact.lat, p.lon - exact.lon) < 0.008);
        if (duplicate >= 0) all.splice(duplicate, 1);
        all.unshift(exact);
      }
      const best = all[0];
      select(best);
      input.value = q;
      $('emptyQuery').hidden = false;
      lastAnswer = { q, all };
    } catch (_) {
      if (!ctl.signal.aborted) {
        await Promise.all([cities(), Towns.load(q)]);
        if (!ctl.signal.aborted) {
          const known = nearby(q);
          if (known.length && known[0].exact) {
            select(known[0]);
            input.value = q;
            $('emptyQuery').hidden = false;
            lastAnswer = { q, all: known, local: true };
            return;
          }
          showResults(
            known,
            known.length
              ? 'Address search is offline. Choose a local result.'
              : 'Address search is offline. Try a city, coordinates or drop a pin.',
          );
        }
      }
    } finally {
      if (queryJob === ctl) queryJob = null;
    }
  }
  let lastAnswer = null;
  function find() {
    input.focus();
    input.select();
    if (input.value.trim() && lastAnswer?.q === input.value.trim())
      showResults(
        lastAnswer.all,
        lastAnswer.local ? 'Local matches · GeoNames' : 'Choose a different match · Photon / OpenStreetMap',
      );
    else typeahead();
    cities();
  }
  input.addEventListener('focus', () => {
    const q = input.value.trim();
    if (q && lastAnswer?.q === q)
      showResults(
        lastAnswer.all,
        lastAnswer.local ? 'Local matches · GeoNames' : 'Choose a result · Photon / OpenStreetMap',
      );
    else typeahead();
    cities();
  });
  input.addEventListener('click', () => {
    if ($('resultsBox').hidden) find();
  });
  input.addEventListener('input', () => {
    queryJob = nullify(queryJob);
    typeahead();
  });
  function nullify(job) {
    job?.abort();
    return null;
  }
  $('finder').addEventListener('submit', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSearch();
      input.blur();
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !results.length || $('resultsBox').hidden) return;
    e.preventDefault();
    const n = results.length;
    highlighted =
      highlighted < 0
        ? e.key === 'ArrowDown'
          ? 0
          : n - 1
        : (highlighted + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    const current = $('placeOpt' + highlighted);
    for (const el of $('matches').children) el.setAttribute('aria-selected', String(el === current));
    input.setAttribute('aria-activedescendant', current.id);
    current.scrollIntoView({ block: 'nearest' });
  });
  document.addEventListener('pointerdown', (e) => {
    if (!dock.contains(e.target) && !$('resultsBox').hidden) closeSearch();
  });
  document.addEventListener('focusin', (e) => {
    if (!dock.contains(e.target) && !$('resultsBox').hidden) closeSearch();
  });
  on('emptyQuery', () => {
    input.value = '';
    find();
  });
  on('brand', () => select(studies.nyc));
  on('exploreBtn', () => libraryDialog());
  on('returnPin', () => {
    if (Outlook.opened()) {
      Outlook.fit();
      return;
    }
    deck?.aim(activePlace);
    panel.hidden = false;
  });
  function changeZoom(delta) {
    if (!deck) return;
    const pos = deck.project(activePlace);
    const canSee =
      !panel.hidden && pos.x > 12 && pos.y > 42 && pos.x < innerWidth - 12 && pos.y < innerHeight - 20;
    if (delta > 0 && deck.aerial() && deck.zoom() >= 13.49) {
      status('Satellite detail stops here. Switch to Map for closer street views.');
      return;
    }
    deck.step(delta, canSee ? activePlace : null);
  }
  on('moreMap', () => changeZoom(1));
  on('lessMap', () => changeZoom(-1));
  on('street', () => deck?.switch(false));
  on('aerial', () => {
    if (!deck) return;
    const pt = deck.project(activePlace);
    const inView = pt.x >= 0 && pt.y >= 0 && pt.x < innerWidth && pt.y < innerHeight;
    deck.switch(true, inView && !Outlook.opened() ? activePlace : null);
  });
  on('resume', resume);
  on('centerScan', () => {
    const [lon, lat] = deck.center();
    select({ place: 'Dropped pin', country: coordinate([lon, lat]), lon, lat, zoom: deck.zoom() });
  });
  for (const k of ['selectedPoint', 'pointText'])
    on(k, () => {
      panel.hidden = false;
      measure(deck);
    });
  window.addEventListener('resize', () =>
    requestAnimationFrame(() => {
      if (exploring() && deck) {
        const switchLayout = phone() !== lastWidth <= 760;
        deck.resize();
        if (Outlook.opened() && (switchLayout || Math.abs(innerWidth - lastWidth) > 30)) Outlook.fit(false);
        else if (switchLayout && activePlace && !panel.hidden)
          deck.aim({ ...activePlace, zoom: deck.zoom() }, false);
        measure(deck);
      }
      lastWidth = innerWidth;
    }),
  );
  return { open, review, loading, back, find };
})();
openApp();
