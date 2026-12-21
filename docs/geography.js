/* Street navigation and geocoding are independent of the satellite classifier.
 * No personal data, credentials or map labels enter the change calculation.
 */
const Geography = (() => {
  const placesAPI = 'https://photon.komoot.io/api/';
  const tiles = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg';
  const cache = new Map();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const number = (n) => typeof n === 'number' && Number.isFinite(n);
  const within = ([lng, lat]) => number(lng) && number(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 85;
  const address = (v) => String(v ?? '').slice(0, 130);
  const unique = (a) => Array.from(new Set(a.filter(Boolean))).join(', ');
  function placeFromFeature(f) {
    if (
      f?.geometry?.type !== 'Point' ||
      !Array.isArray(f.geometry.coordinates) ||
      !within(f.geometry.coordinates)
    )
      return null;
    const [lon, lat] = f.geometry.coordinates;
    const p = f.properties || {},
      street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const place = address(p.name || street || p.city || p.county || p.state || p.country);
    const country = unique(
      [street, p.city || p.locality || p.county, p.state, p.country]
        .map(address)
        .filter((v) => v !== place),
    );
    if (!place) return null;
    const level = {
      country: 5,
      state: 7,
      county: 9,
      city: 11.9,
      district: 13,
      locality: 13,
      street: 14.5,
      house: 15,
    };
    return {
      place,
      country: country || coordinate([lon, lat]),
      lat,
      lon,
      zoom: level[p.type] || 13,
      size: 768,
    };
  }
  let last = 0;
  // The public geocoder is used only for user-submitted queries. Keystrokes stay in the local index.
  async function lookup(text, signal) {
    const key = text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (cache.has(key)) return cache.get(key);
    const start = Math.max(Date.now(), last + 1250);
    last = start;
    if (start > Date.now()) await sleep(start - Date.now());
    signal.throwIfAborted();
    const ctl = new AbortController(),
      cancel = () => ctl.abort(),
      timeout = setTimeout(cancel, 10500);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const url = new URL(placesAPI);
      url.search = new URLSearchParams({ q: text, limit: 8, lang: 'en' });
      const r = await fetch(url, {
        signal: ctl.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!r.ok) throw Error('No search service');
      const j = await r.json();
      if (!Array.isArray(j.features)) throw Error('Invalid search response');
      const rows = j.features.map(placeFromFeature).filter(Boolean);
      if (cache.size >= 48) cache.delete(cache.keys().next().value);
      cache.set(key, rows);
      return rows;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
  }
  const link = (u, n) => '<a href="' + u + '" target="_blank" rel="noopener">' + n + '</a>';
  function credit(aerial) {
    $('mapCredit').innerHTML = aerial
      ? link('https://maps.eox.at/', 'EOX Maps') +
        ' · ' +
        link('https://cloudless.eox.at/', 'EOxCloudless') +
        ' by ' +
        link('https://eox.at', 'EOX IT Services GmbH') +
        ' · Contains modified Copernicus Sentinel data 2025'
      : link('https://openfreemap.org/', 'OpenFreeMap') +
        ' · ' +
        link('https://openmaptiles.org/', 'OpenMapTiles') +
        ' · ' +
        link('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors');
    active('street', !aerial);
    active('aerial', aerial);
    document.body.classList.toggle('photoMap', aerial);
  }
  function script(file) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = 'vendor/' + file + '.js';
      tag.onload = resolve;
      tag.onerror = reject;
      document.head.append(tag);
    });
  }
  // Stable, north-up map adapter. Preserve the product's unrotated UTM view when switching modes.
  async function create(initial, callbacks) {
    const start = [initial.lon, initial.lat];
    let map,
      engine,
      photo = false,
      loaded = false,
      drawn = false;
    // A same-scale rendering of the initial view provides geographic context while tiles arrive.
    // Keep it tied to the map coordinates even during a drag. Never substitute it for another area.
    const preview = $('mapFallback');
    const origin = { lon: -74.010358, lat: 40.741791 };
    const cached = initial.key === 'nyc';
    preview.hidden = !cached;
    if (cached) credit(false);
    function reposition() {
      if (!cached || !engine || drawn || photo) {
        preview.hidden = true;
        return;
      }
      const c = engine.project(origin),
        s = 2 ** (engine.zoom() - 12.8);
      preview.hidden =
        s < 0.32 ||
        s > 3 ||
        c.x + 757 * s < 0 ||
        c.x - 1093 * s > innerWidth ||
        c.y + 550 * s < 0 ||
        c.y - 550 * s > innerHeight;
      if (!preview.hidden) {
        preview.style.left = c.x - 1093 + 'px';
        preview.style.top = c.y - 550 + 'px';
        preview.style.transform = 'scale(' + s + ')';
      }
    }
    const available = () => {
      if (!drawn) {
        drawn = true;
        preview.hidden = true;
        callbacks.status('');
      }
    };
    const host = $('streetMap');
    const update = () => {
      reposition();
      callbacks.move(engine);
    };
    const click = (lon, lat, label) => {
      lon = ((lon + 540) % 360) - 180;
      if (!within([lon, lat])) return;
      callbacks.point({
        place: label?.slice(0, 90) || 'Dropped pin',
        country: coordinate([lon, lat]),
        lat,
        lon,
        size: 768,
        zoom: engine.zoom(),
      });
    };
    const initialPhoto = initial.aerial === true;
    const shift = () => (innerWidth > 760 ? [Math.min(178, innerWidth * 0.14), 0] : [0, -88]);
    const position = (p) => [p.lon, p.lat];
    // Sentinel's roughly 10 m pixels do not become house-level aerial photography on zoom.
    const maxPhotoZoom = 13.5;
    const actualZoom = (p) => Math.max(2, Math.min(photo ? maxPhotoZoom : 18, p.zoom || 12.1));
    const zoomDuration = () => (reduce() ? 0 : 340);
    function rasterFallback() {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'vendor/leaflet.css';
      document.head.append(link);
      return script('leaflet').then(() => {
        host.replaceChildren();
        photo = true;
        preview.hidden = true;
        const target = document.createElement('div');
        target.className = 'flatMap';
        host.append(target);
        const deck = L.map(target, {
          zoomControl: false,
          attributionControl: false,
          zoomSnap: 0.25,
          minZoom: 2,
          maxZoom: maxPhotoZoom + 1,
          worldCopyJump: true,
        });
        L.tileLayer(tiles, {
          maxNativeZoom: 14,
          maxZoom: maxPhotoZoom + 1,
          updateWhenIdle: true,
          keepBuffer: 1,
        })
          .on('tileload', available)
          .on('tileerror', () => {
            if (!drawn)
              callbacks.status('Satellite map unavailable. Use Explore to see the bundled examples.');
          })
          .addTo(deck);
        engine = {
          aim(p, animate = true) {
            const z = actualZoom(p) + 1;
            const center = deck.project([p.lat, p.lon], z).subtract(L.point(...shift()));
            deck.setView(deck.unproject(center, z), z, { animate: animate && !reduce() });
            update();
          },
          center: () => {
            const c = deck.getCenter().wrap();
            return [c.lng, c.lat];
          },
          project: (p) => deck.latLngToContainerPoint([p.lat, p.lon]),
          zoom: () => deck.getZoom() - 1,
          step: (k, at) =>
            at
              ? deck.setZoomAround([at.lat, at.lon], deck.getZoom() + k, { animate: !reduce() })
              : deck.setZoom(deck.getZoom() + k, { animate: !reduce() }),
          resize: () => {
            deck.invalidateSize({ animate: false });
            update();
          },
          aerial: () => true,
          switch: () => callbacks.status('Street view needs WebGL. Satellite navigation still works.'),
        };
        deck.on('move zoom resize', update);
        deck.on('click', (e) => click(e.latlng.lng, e.latlng.lat));
        $('street').disabled = true;
        credit(true);
        engine.aim(initial, false);
        callbacks.ready(engine);
        return engine;
      });
    }
    try {
      if (!document.createElement('canvas').getContext('webgl2')) return await rasterFallback();
      const [style] = await Promise.all([Earth.asset('data/streets.json'), script('maplibre-gl')]);
      maplibregl.setWorkerCount?.(2);
      const originalLayers = style.layers.map((l) => l.id);
      style.sources.satellite = { type: 'raster', tiles: [tiles], tileSize: 256, minzoom: 0, maxzoom: 14 };
      style.layers.push({
        id: 'aerialLayer',
        type: 'raster',
        source: 'satellite',
        layout: { visibility: 'none' },
        paint: { 'raster-fade-duration': 180 },
      });
      map = new maplibregl.Map({
        container: host,
        style,
        center: start,
        zoom: actualZoom(initial),
        maxZoom: 18.5,
        minZoom: 1.25,
        attributionControl: false,
        pitchWithRotate: false,
        dragRotate: false,
        maxPitch: 0,
        touchZoomRotate: true,
        fadeDuration: 140,
        canvasContextAttributes: { antialias: false },
        refreshExpiredTiles: true,
        renderWorldCopies: true,
      });
      map.touchZoomRotate.disableRotation();
      engine = {
        aim(p, animate = true) {
          map.stop();
          map.easeTo({
            center: position(p),
            zoom: actualZoom(p),
            offset: shift(),
            duration: animate && !reduce() ? 650 : 0,
            essential: false,
          });
          update();
        },
        center: () => map.getCenter().wrap().toArray(),
        zoom: () => map.getZoom(),
        project(p) {
          const ll = position(p);
          ll[0] += 360 * Math.round((map.getCenter().lng - ll[0]) / 360);
          return map.project(ll);
        },
        step: (k, at) =>
          map.zoomTo(map.getZoom() + k, {
            duration: zoomDuration(),
            ...(at ? { around: position(at) } : {}),
          }),
        resize: () => {
          map.resize();
          update();
        },
        aerial: () => photo,
        switch(aerial, at) {
          photo = aerial;
          preview.hidden = true;
          if (!loaded) return;
          const closeUp = aerial && map.getZoom() > maxPhotoZoom;
          map.setMaxZoom(aerial ? maxPhotoZoom : 18.5);
          if (closeUp && at) engine.aim({ ...at, zoom: 13.1 }, false);
          for (const id of originalLayers)
            map.setLayoutProperty(id, 'visibility', aerial ? 'none' : 'visible');
          map.setLayoutProperty('aerialLayer', 'visibility', aerial ? 'visible' : 'none');
          credit(aerial);
          callbacks.status(closeUp ? 'Showing the 2025 mosaic at satellite scale.' : '');
          update();
        },
      };
      map.on('move', update);
      map.on('resize', update);
      map.on('click', (e) => {
        const t = map
          .queryRenderedFeatures(e.point)
          .find((f) => f.layer.type === 'symbol' && f.properties.name);
        click(e.lngLat.lng, e.lngLat.lat, String(t?.properties?.['name:en'] || t?.properties?.name || ''));
      });
      map.on('sourcedata', (e) => {
        if (e.tile && e.tile.state === 'loaded' && e.sourceId === (photo ? 'satellite' : 'openmaptiles'))
          available();
      });
      map.on('error', (e) => {
        console.warn('Map style', e.error?.message);
        if (!drawn)
          callbacks.status('Map tiles unavailable. Try another layer or open a comparison in Explore.');
      });
      map.once('style.load', () => {
        loaded = true;
        if (photo || initialPhoto) engine.switch(true);
        else credit(false);
        callbacks.ready(engine);
      });
      map.once('idle', () => {
        if (!drawn && map.queryRenderedFeatures().some((f) => f.source === 'openmaptiles')) available();
      });
      engine.aim(initial, false);
      credit(false);
      setTimeout(() => {
        if (!drawn)
          callbacks.status('Tiles unavailable? Switch map layers or open a saved comparison in Explore.');
      }, 11000);
      return engine;
    } catch (_) {
      map?.remove();
      return rasterFallback();
    }
  }
  return { create, lookup, within, placeFromFeature };
})();
