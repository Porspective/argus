'use strict';
const $ = (id) => document.getElementById(id);
const svg = (n) => '<svg aria-hidden="true"><use href="#' + n + '"/></svg>';
const esc = (t) =>
  String(t).replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  );
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const active = (id, flag) => $(id).setAttribute('aria-pressed', String(!!flag));
const when = (d) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const year = (d) => Number(d.slice(0, 4));
const fmt = (n, p = 1) => n.toLocaleString('en-US', { minimumFractionDigits: p, maximumFractionDigits: p });
const km = (n) => fmt(n / 10000, 2) + ' km²';
const coordinate = ([lon, lat], p = 4) =>
  Math.abs(lat).toFixed(p) +
  '°' +
  (lat < 0 ? 'S' : 'N') +
  '  ' +
  Math.abs(lon).toFixed(p) +
  '°' +
  (lon < 0 ? 'W' : 'E');
const on = (id, f) => $(id).addEventListener('click', f);
const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
const cityDefs = {
  nyc: {
    place: 'Little Island',
    country: 'New York City, United States',
    title: 'A park in the Hudson',
    point: [369, 417],
    zoom: 5.9,
    light: 0.92,
    text: 'This hand-picked spot is Pier 55. Between the two footbridges, a park opened in 2021. The river itself also changes color. Try the timeline to see which changes last.',
    label: 'Hudson River Park',
    link: 'https://hudsonriverpark.org/locations/pier-55-little-island/',
  },
  berlin: {
    place: 'Grünheide',
    country: 'Brandenburg, Germany',
    title: 'A factory in the forest',
    point: 0,
    zoom: 3.05,
    light: 1.28,
    text: 'Drag the divider across the trees. The model’s first pick lands on the site of Tesla’s Berlin-Brandenburg factory.',
    label: 'State construction record',
    link: 'https://brandenburg.de/cms/detail.php/144608',
  },
  hk: {
    place: 'Hong Kong',
    country: 'Chek Lap Kok, Hong Kong',
    title: 'A runway built over water',
    point: 2,
    zoom: 1.8,
    light: 1.16,
    text: 'Look north of the old airport. Reclaimed land connects a new runway to the terminal area. The three-runway system opened in 2024.',
    label: 'Airport Authority record',
    link: 'https://www.hongkongairport.com/en/media-centre/press-release/2024/pr_1763',
  },
  austin: {
    place: 'Austin',
    country: 'Texas, United States',
    title: 'A new roof at the bend',
    point: 2,
    zoom: 2.95,
    light: 1,
    text: 'Follow the Colorado River past the factory site east of Austin. The bright roof is easy to see. The surrounding earthworks are harder to separate from bare soil.',
    label: 'Tesla’s site listing',
    link: 'https://www.tesla.com/contact',
  },
  norman: {
    place: 'Norman',
    country: 'Oklahoma, United States',
    title: 'A closer look at Norman',
    point: 0,
    zoom: 2.4,
    light: 0.97,
    text: 'Look for a change that stays visible over several years. Turn on infrared to see where vegetation gives way to a different surface.',
  },
  vegas: {
    place: 'Las Vegas',
    country: 'Nevada, United States',
    title: 'A demolition the top five missed',
    point: [570, 264],
    zoom: 4.2,
    light: 0.65,
    text: 'This hand-picked spot marks the former Tropicana site. Compare 2023 and 2025 to see what disappeared. The model ranked other changes higher.',
    label: 'Demolition record',
    link: 'https://www.mlb.com/press-release/press-release-tropicana-las-vegas-says-final-farewell-with-historic-implosion-making-way-for-a-s-ballpark',
  },
  phoenix: {
    place: 'West Valley',
    country: 'Phoenix area, Arizona',
    title: 'A field can fool the model',
    point: 0,
    zoom: 2.6,
    light: 0.72,
    text: 'Play the sequence. The first patch loses its green cover, then greens up again. The model sees a real difference, but crops can look like construction.',
  },
};
let scene = null,
  tab = 'findings',
  method = 'model',
  band = 'true',
  showPins = true,
  showMask = false,
  mode = 'compare';
let view = { x: 0, y: 0, scale: 1, split: 0.405 },
  focus = null,
  frame = null,
  loop = null,
  job = null,
  token = 0,
  noticeTimer,
  baseLayer = null,
  cache = new Map(),
  preloadToken = 0;
const viewer = $('map'),
  screen = $('raster'),
  context = screen.getContext('2d', { alpha: false });
const isPhone = () => window.innerWidth <= 840;
function toast(s, time = 3400) {
  clearTimeout(noticeTimer);
  $('notice').hidden = false;
  $('notice').textContent = s;
  noticeTimer = setTimeout(() => ($('notice').hidden = true), time);
}
function dialog(title, content, wide = false) {
  $('modalTitle').textContent = title;
  $('body').innerHTML = content;
  $('modal').classList.toggle('wide', wide);
  if (!$('modal').open) $('modal').showModal();
  $('modal').scrollTop = 0;
}
function closeModal() {
  if ($('modal').open) $('modal').close();
}
on('dismiss', closeModal);
$('modal').addEventListener('close', () => {
  if (!$('modal').open) {
    cancelJob();
    if ($('taskText')) token++;
  }
});
$('modal').addEventListener('click', (e) => {
  const r = $('modal').getBoundingClientRect();
  if (
    e.target === $('modal') &&
    (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom)
  )
    closeModal();
});
async function decode(path, w, dual) {
  const bmp = await createImageBitmap(await Earth.asset(path, 'blob'), {
    colorSpaceConversion: 'none',
  });
  if (bmp.width !== w || bmp.height !== (dual ? w * 2 : w)) {
    bmp.close();
    throw Error('Mismatched observation dimensions.');
  }
  const c = canvas(bmp.width, bmp.height),
    ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const rgba = ctx.getImageData(0, 0, c.width, c.height).data,
    n = w * w,
    buf = new Uint8Array((dual ? 5 : 3) * n);
  if (dual)
    for (let i = 0; i < n; i++) {
      buf[i] = rgba[i * 4];
      buf[i + n] = rgba[i * 4 + 1];
      buf[i + 2 * n] = rgba[i * 4 + 2];
      buf[i + 3 * n] = rgba[(i + n) * 4];
      buf[i + 4 * n] = rgba[(i + n) * 4 + 1];
    }
  else
    for (let i = 0; i < n; i++) {
      buf[i * 3] = rgba[i * 4];
      buf[i * 3 + 1] = rgba[i * 4 + 1];
      buf[i * 3 + 2] = rgba[i * 4 + 2];
    }
  c.width = c.height = 1;
  return buf;
}
async function loadFrame(s, f) {
  if (f.data) return f;
  if (!f.pending)
    f.pending = decode('data/' + s.key + '/' + f.meta.date + '.webp', s.grid.size, true)
      .then((data) => {
        f.data = data;
        return f;
      })
      .finally(() => delete f.pending);
  return f.pending;
}
function allHits() {
  if (method === 'patches') return (scene.meta.patches ??= Field.patches(scene.bytes, scene.grid.size));
  return scene.meta[method === 'model' ? 'hits' : 'simple'];
}
function rows() {
  return allHits().slice(0, 5);
}
function coord(p) {
  return Earth.lonlat(scene.grid, p.x + 0.5, p.y + 0.5);
}
function pair() {
  return [scene.a, scene.b];
}
function imageOf(f) {
  if (!f?.data) return null;
  const key = f.meta.date + band;
  if (cache.has(key)) return cache.get(key);
  const n = scene.grid.size,
    c = canvas(n, n);
  c.getContext('2d').putImageData(
    new ImageData(Field.render(f.data, n, band, scene.info.light), n, n),
    0,
    0,
  );
  if (cache.size >= 4) {
    const first = cache.keys().next().value;
    cache.get(first).width = 1;
    cache.delete(first);
  }
  cache.set(key, c);
  return c;
}
function mapLayer() {
  if (baseLayer) return baseLayer;
  const n = scene.grid.size,
    bytes = scene.bytes,
    bit = method !== 'simple' ? 2 : 4,
    c = canvas(n, n);
  const d = new ImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const flag = bytes[3 * i + 2],
      active = flag & bit;
    if (flag & 1 && !active) continue;
    const j = 4 * i;
    if (flag & 1) {
      const border = [i - 1, i + 1, i - n, i + n].some((k) => !(bytes[k * 3 + 2] & bit));
      d.data[j] = 207;
      d.data[j + 1] = 255;
      d.data[j + 2] = 59;
      d.data[j + 3] = border ? 212 : 87;
    } else {
      d.data[j] = 104;
      d.data[j + 1] = 112;
      d.data[j + 2] = 132;
      d.data[j + 3] = ((i % n) + Math.floor(i / n)) % 6 < 2 ? 185 : 74;
    }
  }
  c.getContext('2d').putImageData(d, 0, 0);
  baseLayer = c;
  return c;
}
function rect() {
  const w = viewer.clientWidth,
    h = viewer.clientHeight,
    n = scene.grid.size;
  const z = (Math.min(w, h) / n) * view.scale;
  return { w, h, n, z, x: w / 2 - view.x * z, y: h / 2 - view.y * z };
}
function keepInside() {
  const { w, h, n, z } = rect();
  const marginX = Math.min(n / 2, w / (2 * z)),
    marginY = Math.min(n / 2, h / (2 * z));
  view.x = clamp(view.x, marginX, n - marginX);
  view.y = clamp(view.y, marginY, n - marginY);
}
function renderMap() {
  if (!scene || !viewer.clientWidth || !viewer.clientHeight) return;
  keepInside();
  const r = rect(),
    dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.round(r.w * dpr),
    H = Math.round(r.h * dpr);
  if (screen.width !== W || screen.height !== H) {
    screen.width = W;
    screen.height = H;
  }
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.fillStyle = '#e2e7e9';
  context.fillRect(0, 0, r.w, r.h);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  const draw = (f) => {
    const im = imageOf(f);
    if (im) context.drawImage(im, r.x, r.y, r.n * r.z, r.n * r.z);
  };
  if (mode === 'compare') {
    draw(scene.b);
    context.save();
    context.beginPath();
    context.rect(0, 0, r.w * view.split, r.h);
    context.clip();
    draw(scene.a);
    context.restore();
  } else draw(mode === 'single' ? frame : mode === 'before' ? scene.a : scene.b);
  if (showMask && mode !== 'single') {
    context.imageSmoothingEnabled = false;
    context.drawImage(mapLayer(), r.x, r.y, r.n * r.z, r.n * r.z);
  }
  $('seam').style.left = 100 * view.split + '%';
  $('grip').setAttribute('aria-valuenow', Math.round(view.split * 100));
  $('stampA').hidden =
    mode === 'after' || (mode === 'compare' && view.split * r.w < ($('stampA').offsetWidth || 100) + 26);
  $('stampB').hidden =
    mode === 'before' ||
    mode === 'single' ||
    (mode === 'compare' && (1 - view.split) * r.w < ($('stampB').offsetWidth || 100) + 26);
  for (const m of $('pins').children) {
    const x = r.x + (+m.dataset.x + 0.5) * r.z,
      y = r.y + (+m.dataset.y + 0.5) * r.z;
    m.style.left = x + 'px';
    m.style.top = y + 'px';
    m.hidden =
      x < 8 ||
      x > r.w - 8 ||
      y < 8 ||
      y > r.h - 8 ||
      (mode === 'compare' && Math.abs(x - r.w * view.split) < 20 && Math.abs(y - r.h / 2) < 30);
  }
  const dist =
    [20, 50, 100, 200, 500, 1000, 2000, 5000]
      .filter((s) => (s * r.z) / 10 < r.w * 0.26 && (s * r.z) / 10 < 125)
      .pop() || 20;
  $('scale').style.width = (dist * r.z) / 10 + 'px';
  $('scale').textContent = dist >= 1000 ? dist / 1000 + ' km' : dist + ' m';
  $('coord').textContent = coordinate(Earth.lonlat(scene.grid, view.x, view.y));
  $('zoomOut').disabled = view.scale <= 1;
  $('zoomIn').disabled = view.scale >= 8;
}
function indicators() {
  const one = mode === 'single';
  for (const k of ['compare', 'before', 'after']) active(k, k === mode);
  active('markers', showPins);
  active('mask', showMask && !one);
  $('mask').disabled = one;
  $('legend').hidden = (!showMask || one) && band === 'true';
  $('legend').innerHTML =
    (showMask && !one ? '<b></b>Flagged<i></i>Excluded' : '') +
    (band !== 'true'
      ? '<div>' +
        (band === 'infrared' ? 'Red · strong near-infrared' : 'Green · high NDVI / Blue · low NDVI') +
        '</div>'
      : '');
  $('seam').hidden = mode !== 'compare';
  $('stampA').innerHTML = one ? when(frame.meta.date) : '<span>Before</span>' + when(scene.a.meta.date);
  $('stampB').innerHTML = '<span>After</span>' + when(scene.b.meta.date);
  const fs = one ? [frame] : pair();
  $('credit').textContent =
    'Contains modified Copernicus Sentinel data ' +
    [...new Set(fs.map((t) => year(t.meta.date)))].join(', ');
  for (const el of $('timeline').children) {
    const idx = +el.dataset.i;
    el.setAttribute(
      'aria-pressed',
      String(
        one
          ? scene.frames[idx] === frame
          : mode === 'compare'
            ? pair().includes(scene.frames[idx])
            : scene.frames[idx] === (mode === 'before' ? scene.a : scene.b),
      ),
    );
  }
  $('filmTitle').textContent = one ? when(frame.meta.date) : 'Timeline';
  $('filmHint').textContent = one ? 'Select Compare to return' : 'Choose a capture to inspect it';
  $('layerName').textContent = { true: 'True color', infrared: 'Infrared', vegetation: 'NDVI' }[band];
}
function addPins() {
  const nodes = [];
  for (const [i, p] of rows().entries()) nodes.push({ p, index: i });
  if (focus && focus.index < 0) nodes.push({ p: focus, index: -1 });
  $('pins').innerHTML = nodes
    .map(
      ({ p, index }) =>
        '<button data-x="' +
        p.x +
        '" data-y="' +
        p.y +
        '" data-index="' +
        index +
        '" aria-label="' +
        (index < 0 ? 'Inspected point' : 'Inspect location ' + (index + 1)) +
        '" class="marker ' +
        (focus?.index === index ? 'current' : '') +
        '"><span>' +
        (index < 0 ? '+' : String(index + 1).padStart(2, '0')) +
        '</span></button>',
    )
    .join('');
  $('pins').hidden = !showPins;
  for (const m of $('pins').children)
    m.onclick = () => {
      const idx = +m.dataset.index;
      choose(idx < 0 ? focus : rows()[idx], idx, true, true);
    };
}
function repaint() {
  indicators();
  addPins();
  renderMap();
}
function stop() {
  requestFrameId++;
  if (loop) {
    clearTimeout(loop.timer);
    loop = null;
  }
  $('playBtn').innerHTML = svg('play');
  $('playBtn').setAttribute('aria-label', 'Play timeline');
  $('playBtn').title = 'Play timeline';
}
function setMode(value) {
  if (!scene) return;
  stop();
  mode = value;
  if (mode === 'compare' && (view.split < 0.08 || view.split > 0.92)) view.split = 0.4;
  repaint();
}
function jump(p, zoom) {
  const n = scene.grid.size;
  view.scale = zoom || clamp(view.scale, 2.7, 5);
  view.x = p ? p.x + 0.5 : n / 2;
  view.y = p ? p.y + 0.5 : n / 2;
}
function choose(p, index = -1, center = true, evidence = false) {
  if (!p) return;
  stop();
  focus = { x: p.x, y: p.y, index };
  if (center) {
    jump(
      p,
      p.size
        ? clamp((scene.grid.size / Math.max(p.right - p.left + 1, p.bottom - p.top + 1)) * 0.68, 1, 5)
        : undefined,
    );
    view.split = 0.39;
    mode = 'compare';
  }
  tab = evidence ? 'evidence' : 'findings';
  repaint();
  renderSide();
  if (evidence && isPhone() && !center) $('results').scrollIntoView({ block: 'center' });
  if (evidence && center && !isPhone()) $('panelContent').scrollTop = 0;
}
function setZoom(k, x = viewer.clientWidth / 2, y = viewer.clientHeight / 2) {
  if (!scene) return;
  const r = rect();
  const newZ = clamp(view.scale * k, 1, 8);
  view.x += ((x - r.w / 2) / r.z) * (1 - view.scale / newZ);
  view.y += ((y - r.h / 2) / r.z) * (1 - view.scale / newZ);
  view.scale = newZ;
  renderMap();
}
function fit() {
  if (scene) {
    jump(null, 1);
    renderMap();
  }
}
function recenter() {
  if (scene) {
    jump(focus, scene.info.zoom || 2.9);
    renderMap();
  }
}
for (const id of ['shareBtn', 'exportBtn']) $(id).disabled = true;
function wireMap() {
  let fingers = new Map(),
    action = '',
    last = null,
    start = null,
    moved = false,
    distance = 0;
  const local = (e) => {
    const b = viewer.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  };
  const pinch = () => {
    const [a, b] = Array.from(fingers.values());
    return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
  };
  const divider = (x) => {
    view.split = clamp(x / viewer.clientWidth, 0.015, 0.985);
    renderMap();
  };
  viewer.addEventListener('pointerdown', (e) => {
    if (!scene || e.button > 0 || e.target.closest('.maptools,.marker')) return;
    const pt = local(e);
    if (e.target.closest('#grip')) $('grip').focus({ preventScroll: true });
    fingers.set(e.pointerId, pt);
    viewer.setPointerCapture(e.pointerId);
    if (fingers.size > 1) {
      action = 'pinch';
      moved = true;
      distance = pinch();
      return;
    }
    last = start = pt;
    action = e.target.closest('#seam') ? 'divide' : 'pan';
    moved = false;
  });
  viewer.addEventListener('pointermove', (e) => {
    if (!scene || !fingers.has(e.pointerId)) return;
    const pt = local(e);
    fingers.set(e.pointerId, pt);
    if (fingers.size >= 2) {
      const d = pinch();
      setZoom(d / distance);
      distance = d;
      return;
    }
    if (Math.hypot(pt[0] - start[0], pt[1] - start[1]) > 4) moved = true;
    if (action === 'divide') divider(pt[0]);
    if (action === 'pan' && moved) {
      const z = rect().z;
      view.x -= (pt[0] - last[0]) / z;
      view.y -= (pt[1] - last[1]) / z;
      renderMap();
    }
    last = pt;
  });
  const up = (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId);
    if (!moved && action === 'pan' && e.type === 'pointerup') {
      const r = rect(),
        [x, y] = local(e),
        ix = Math.floor((x - r.x) / r.z),
        iy = Math.floor((y - r.y) / r.z);
      if (ix >= 0 && iy >= 0 && ix < r.n && iy < r.n) {
        showPins = true;
        choose({ x: ix, y: iy }, -1, false, true);
      }
    }
    if (!fingers.size) action = '';
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    viewer.addEventListener(type, up);
  viewer.addEventListener(
    'wheel',
    (e) => {
      if (!scene || (isPhone() && !e.ctrlKey)) return;
      e.preventDefault();
      setZoom(Math.exp(-clamp(e.deltaY, -100, 100) * 0.0038), ...local(e));
    },
    { passive: false },
  );
  viewer.addEventListener('keydown', (e) => {
    if (!scene) return;
    if (e.target === $('grip')) {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        divider(
          (e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? 1
              : view.split + (e.key === 'ArrowLeft' ? -0.04 : 0.04)) * viewer.clientWidth,
        );
      }
      return;
    }
    if (e.target !== viewer) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', '+', '-', '0'].includes(e.key)) {
      e.preventDefault();
      if (e.key === ' ') setMode(mode === 'after' ? 'before' : 'after');
      if (e.key === '+' || e.key === '-') setZoom(e.key === '+' ? 1.32 : 1 / 1.32);
      if (e.key === '0') fit();
      const d = 42 / rect().z;
      if (e.key === 'ArrowLeft') view.x -= d;
      if (e.key === 'ArrowRight') view.x += d;
      if (e.key === 'ArrowUp') view.y -= d;
      if (e.key === 'ArrowDown') view.y += d;
      renderMap();
    }
  });
  new ResizeObserver(() => renderMap()).observe(viewer);
}
for (const k of ['compare', 'before', 'after']) on(k, () => setMode(k));
on('markers', () => {
  if (scene) {
    showPins = !showPins;
    repaint();
  }
});
on('mask', () => {
  if (scene) {
    showMask = !showMask;
    repaint();
  }
});
on('zoomIn', () => setZoom(1.35));
on('zoomOut', () => setZoom(1 / 1.35));
on('fitMap', fit);
on('locate', recenter);
wireMap();

function detail(p) {
  const w = scene.grid.size;
  const [a, b] = pair().map((f) => Field.sample(f.data, w, p.x, p.y));
  let flagged = 0,
    ok = 0,
    all = 0;
  for (let y = Math.max(0, p.y - 10); y <= Math.min(w - 1, p.y + 10); y++)
    for (let x = Math.max(0, p.x - 10); x <= Math.min(w - 1, p.x + 10); x++) {
      if ((p.x - x) ** 2 + (p.y - y) ** 2 > 100) continue;
      const flag = scene.bytes[3 * (y * w + x) + 2];
      all++;
      if (flag & 1) ok++;
      if (flag & (method !== 'simple' ? 2 : 4)) flagged++;
    }
  return { a, b, label: Field.describe(a, b), flagged, ok, all };
}
function thumbnail(el, f, p, width) {
  if (!f.data) return;
  const w = scene.grid.size,
    c = el.getContext('2d');
  c.imageSmoothingQuality = 'high';
  const h = (el.height * width) / el.width;
  c.drawImage(
    imageOf(f),
    clamp(p.x - width / 2, 0, w - width),
    clamp(p.y - h / 2, 0, w - h),
    width,
    h,
    0,
    0,
    el.width,
    el.height,
  );
}
function renderSide() {
  const { info, grid, meta } = scene,
    w = grid.size,
    hits = rows(),
    isModel = method !== 'simple',
    f = $('results');
  $('place').textContent = info.place;
  $('place').title = [info.place, info.country].join(', ');
  $('country').textContent = info.country;
  $('meta').innerHTML =
    '<span><b>' +
    km(meta.offsets.validCount) +
    '</b> clear</span><span><b>' +
    km(isModel ? meta.count : meta.total) +
    '</b> flagged</span>';
  const original =
    method === 'model' &&
    scene.key &&
    year(scene.a.meta.date) === 2019 &&
    year(scene.b.meta.date) === 2025 &&
    isModel;
  $('note').innerHTML =
    method === 'patches'
      ? '<strong>Largest connected changes</strong><p>Touching flagged pixels form one patch. These shapes can span several buildings or fields. Areas measure the entire patch.</p>'
      : original
        ? '<strong>' +
          info.title +
          '</strong><p>' +
          info.text +
          '</p>' +
          (info.link
            ? '<a target="_blank" rel="noopener" href="' +
              info.link +
              '">' +
              info.label +
              ' ' +
              svg('open') +
              '</a>'
            : '')
        : '<strong>' +
          (isModel ? 'Inspect a possible change' : 'Simple image difference') +
          '</strong><p>' +
          (isModel
            ? 'Drag the divider to check a location. Change can also come from crops, shadows or seasonal water.'
            : 'These spots rank the largest shifts in red, green and blue. Compare them with the model’s picks.') +
          '</p>';
  active('findings', tab === 'findings');
  active('evidence', tab === 'evidence');
  if (tab === 'findings') {
    f.innerHTML =
      '<div class="filters"><span>Top ' +
      hits.length +
      (method === 'patches' ? ' · ≥ 0.5 ha' : ' · 100 m radius') +
      '</span><select aria-label="Ranking method" id="rank"><option value="model">ARGUS model</option><option value="patches">Largest patches</option><option value="simple">RGB difference</option></select></div>' +
      hits
        .map((p, i) => {
          const { label, flagged, a, b } = detail(p);
          let measurement = fmt(flagged / 100, 2) + ' ha flagged';
          if (a && b) {
            if (label.includes('Vegetation') || label.includes('Greener'))
              measurement = 'NDVI  ' + fmt(a.ndvi, 2) + ' → ' + fmt(b.ndvi, 2);
            else if (/water/i.test(label))
              measurement = 'Water  ' + fmt(a.water * 100, 0) + ' → ' + fmt(b.water * 100, 0) + '%';
            else
              measurement =
                'Light  ' + fmt(a.brightness * 100, 1) + ' → ' + fmt(b.brightness * 100, 1) + '%';
          }
          if (p.size) measurement = fmt(p.size / 100, 2) + ' ha connected';
          return (
            '<button class="ranked ' +
            (i === focus?.index ? 'current' : '') +
            '" data-hit="' +
            i +
            '"><span class="index">0' +
            (i + 1) +
            '</span><canvas width="104" height="90"></canvas><span><b>' +
            label +
            '</b><small>' +
            measurement +
            '</small></span>' +
            svg('next') +
            '</button>'
          );
        })
        .join('') +
      (!hits.length
        ? '<p class="blurb">No strong locations cleared the review threshold. You can still inspect any point on the map.</p>'
        : '') +
      '<p class="blurb">' +
      (method === 'patches'
        ? 'Ranked by connected area. Tap a patch to check the 100 m around its pin.'
        : 'Nearby pins can belong to one project. Choose Largest patches to group connected changes.') +
      '</p>' +
      '<button id="saveWatch" class="alt border">Save area for later</button><button id="sourcesBtn" class="alt">Captures &amp; sources ' +
      svg('open') +
      '</button>';
    on('saveWatch', saveWatch);
    $('rank').value = method;
    $('rank').onchange = (e) => {
      method = e.target.value;
      baseLayer = null;
      if (method === 'patches') {
        showMask = true;
        showPins = true;
      }
      const h = rows();
      focus = h.length ? { ...h[0], index: 0 } : null;
      if (method === 'patches' || !focus) fit();
      else jump(focus, 2.3);
      mode = 'compare';
      stop();
      repaint();
      renderSide();
    };
    for (const el of f.querySelectorAll('[data-hit]')) {
      const i = +el.dataset.hit,
        p = hits[i];
      thumbnail(el.querySelector('canvas'), scene.b, p, 98);
      el.onclick = () => {
        showPins = true;
        choose(p, i, true, true);
        if (isPhone()) viewer.scrollIntoView({ block: 'center' });
      };
    }
    on('sourcesBtn', sourcesDialog);
  } else {
    if (!focus) {
      f.innerHTML = '<p class="blurb">Click a point on the map to inspect it.</p>';
      return;
    }
    const { a, b, label, flagged, ok, all } = detail(focus);
    const stat = (s, val) => '<div class="statline"><span>' + s + '</span><b>' + val + '</b></div>';
    const diff = (k, m = 1, prec = 2) => fmt(a[k] * m, prec) + ' → ' + fmt(b[k] * m, prec);
    f.innerHTML =
      '<div class="readout"><div class="micro">' +
      (focus.index < 0 ? 'Manual inspection' : 'Location 0' + (focus.index + 1)) +
      ' · 100 m radius</div><h3>' +
      label +
      '</h3>' +
      '<div class="mono">' +
      coordinate(coord(focus), 5) +
      '</div>' +
      (method === 'patches' && focus.index >= 0
        ? stat('Whole patch', fmt(rows()[focus.index].size / 100, 2) + ' ha')
        : '') +
      stat('Flagged pixels', fmt(flagged, 0) + ' of ' + fmt(ok, 0) + ' clear') +
      stat('Flagged area', fmt(flagged / 100, 2) + ' ha') +
      (a && b
        ? stat('Green cover · NDVI', diff('ndvi')) +
          stat('Brightness', diff('brightness', 100, 1) + '%') +
          stat('Water pixels', diff('water', 100, 0) + '%')
        : '<p>Too few clear pixels to describe this spot.</p>') +
      (all < 317 ? '<p>Window clipped at the edge of this scan.</p>' : '') +
      '<div id="history"></div><button id="recheck" class="border">' +
      svg('cross') +
      'Run model again</button><button class="border" id="sourcesBtn">Captures &amp; sources ' +
      svg('open') +
      '</button></div>';
    on('recheck', () => recompute(scene.a, scene.b));
    on('sourcesBtn', sourcesDialog);
    renderTrace();
  }
}
function renderTrace() {
  if (tab !== 'evidence' || !focus || !$('history')) return;
  const fs = scene.frames,
    obs = fs
      .filter((f) => f.data)
      .map((f) => ({
        date: f.meta.date,
        reading: Field.sample(f.data, scene.grid.size, focus.x, focus.y),
      }));
  const t = Field.trace(obs);
  const incomplete = obs.length < fs.length;
  $('history').innerHTML =
    '<div class="micro" style="margin-top:18px">Vegetation index by year</div><div class="plot">' +
    fs
      .map((f) => {
        const r = obs.find((t) => f.meta.date === t.date)?.reading;
        const v = r ? fmt(r.ndvi, 2) : f.data ? 'cloud or missing' : 'load to inspect';
        return (
          '<div aria-label="' +
          year(f.meta.date) +
          ' · ' +
          v +
          '" title="' +
          v +
          '"><i style="height:' +
          (r ? (r.ndvi + 1) * 48 : 2) +
          '%;background:' +
          (r ? (r.ndvi < 0 ? '#2d78d6' : '#1c895f') : '#69716d') +
          '"></i><small>' +
          f.meta.date.slice(2, 4) +
          '</small></div>'
        );
      })
      .join('') +
    '</div><p>NDVI runs from −1 to 1. Taller bars usually indicate greener cover. Blue indicates a negative value, green a nonnegative value.</p>' +
    (incomplete
      ? '<button class="border" id="getHistory">Load missing captures</button>'
      : '<p>' +
        (t
          ? 'The strongest sustained shift in the four bands falls between ' +
            when(t.start) +
            ' and ' +
            when(t.end) +
            '. A split in the series does not date construction.'
          : fs.length < 4
            ? 'Add more captures to check whether this shift lasts.'
            : 'No clear two-period split. Check the images for seasonal variation.') +
        '</p>');
  if (incomplete)
    on('getHistory', async () => {
      try {
        await preload(scene);
        renderTrace();
      } catch (e) {
        toast(e.message);
      }
    });
}
for (const key of ['findings', 'evidence'])
  on(key, () => {
    if (scene) {
      tab = key;
      renderSide();
      $('panelContent').scrollTop = 0;
    }
  });
function updateThumb(f) {
  const i = scene.frames.indexOf(f),
    el = $('timeline').children[i];
  if (!el || !f?.data) return;
  const keep = cache.has(f.meta.date + band);
  thumbnail(
    el.querySelector('canvas'),
    f,
    scene.anchor,
    Math.min(scene.grid.size, scene.info.thumbnail || 310),
  );
  if (!keep && !pair().includes(f) && f !== frame) cache.delete(f.meta.date + band);
}
function film() {
  const fs = scene.frames;
  $('timeline').innerHTML = fs
    .map(
      (f, i) =>
        '<button data-i="' +
        i +
        '" title="' +
        when(f.meta.date) +
        '" aria-label="Show ' +
        when(f.meta.date) +
        '"><canvas width="206" height="110"></canvas><span>' +
        year(f.meta.date) +
        '</span></button>',
    )
    .join('');
  for (const f of fs) updateThumb(f);
  for (const el of $('timeline').children)
    el.onclick = () => {
      stop();
      displayFrame(fs[+el.dataset.i]);
    };
}
let requestFrameId = 0;
async function displayFrame(f) {
  const request = ++requestFrameId,
    s = scene;
  try {
    await loadFrame(s, f);
  } catch (e) {
    toast('This capture could not load. Select another year.');
    stop();
    return;
  }
  if (s !== scene || request !== requestFrameId) return;
  frame = f;
  mode = 'single';
  updateThumb(f);
  indicators();
  renderMap();
  renderTrace();
}
async function preload(s) {
  const id = ++preloadToken;
  let missing = false;
  for (const f of s.frames) {
    if (id !== preloadToken || s !== scene) return;
    if (f.data) continue;
    try {
      await loadFrame(s, f);
    } catch {
      missing = true;
      continue;
    }
    if (id !== preloadToken || s !== scene) return;
    updateThumb(f);
    renderTrace();
  }
  if (missing && id === preloadToken && scene === s) toast('Some years are offline. Tap a year to retry.');
}
on('playBtn', async () => {
  if (!scene) return;
  if (loop) {
    stop();
    return;
  }
  const s = scene;
  let i = 0;
  loop = {};
  const local = loop;
  $('playBtn').innerHTML = svg('pause');
  $('playBtn').setAttribute('aria-label', 'Pause timeline');
  $('playBtn').title = 'Pause timeline';
  const step = async () => {
    if (local !== loop || s !== scene) return;
    await displayFrame(s.frames[i++]);
    if (local !== loop) return;
    if (i >= s.frames.length) {
      stop();
      return;
    }
    local.timer = setTimeout(step, 950);
  };
  await step();
});
function mount(s, reset = true) {
  Atlas.review(s);
  for (const id of ['shareBtn', 'exportBtn', 'method']) $(id).disabled = false;
  stop();
  requestFrameId++;
  cache.clear();
  baseLayer = null;
  preloadToken++;
  scene = s;
  frame = null;
  mode = 'compare';
  tab = 'findings';
  method = 'model';
  band = 'true';
  showMask = false;
  showPins = true;
  const p = s.info.point;
  let idx = Array.isArray(p) ? -1 : s.meta.hits[p] ? p : s.meta.hits.length ? 0 : -1;
  let spot = idx < 0 ? (Array.isArray(p) ? { x: p[0], y: p[1] } : null) : s.meta.hits[idx];
  s.anchor = spot || { x: s.grid.size / 2, y: s.grid.size / 2 };
  focus = spot ? { x: spot.x, y: spot.y, index: idx } : null;
  if (reset) {
    view.split = 0.39;
    jump(spot, s.info.zoom || 1);
  }
  if (!s.key && !s.shared && reset) {
    fit();
    showMask = true;
  }
  if (s.shared) {
    const { x, y, scale, split, rank, mask, pins, layer } = s.shared;
    view = { x, y, scale, split };
    method = rank;
    showMask = mask;
    showPins = pins;
    band = layer;
    focus = s.shared.focus;
    if (focus && (focus.x >= s.grid.size || focus.y >= s.grid.size)) focus = null;
    if (focus && focus.index >= 0) {
      const p = rows()[focus.index];
      if (!p || p.x !== focus.x || p.y !== focus.y) focus.index = -1;
    }
  }
  renderSide();
  film();
  repaint();
  $('waiting').hidden = true;
  $('panelContent').scrollTop = 0;
  window.scrollTo(0, 0);
  if (s.key && !navigator.connection?.saveData)
    preload(s).catch(() => toast('One timeline frame is offline. Tap its year to retry.'));
}
async function loadExample(key, shared = null) {
  if (!Object.hasOwn(cityDefs, key)) key = 'berlin';
  Atlas.loading(key);
  const t = ++token;
  stop();
  cancelJob();
  $('notice').hidden = true;
  $('waiting').hidden = false;
  $('waiting').innerHTML = '<img alt="" src="argus.svg">Opening ' + esc(cityDefs[key].place) + '…';
  try {
    const folder = 'data/' + key + '/';
    const [m, meta] = await Promise.all(
      ['frames.json', 'result.json'].map((file) => Earth.asset(folder + file)),
    );
    const frames = m.frames.map((meta) => ({ meta, packaged: true })),
      s = { ...m, key, info: cityDefs[key], meta, frames, shared };
    const first = frames.find((f) => year(f.meta.date) === 2019),
      last = frames.find((f) => year(f.meta.date) === 2025);
    s.a = first;
    s.b = last;
    [s.bytes] = await Promise.all([
      decode(folder + 'result.webp', s.grid.size, false),
      loadFrame(s, first),
      loadFrame(s, last),
    ]);
    if (t !== token) return;
    if (shared && shared.years.join() !== '2019,2025') {
      const [a, b] = shared.years.map((y) => frames.find((f) => year(f.meta.date) === y));
      if (a && b) {
        await Promise.all([loadFrame(s, a), loadFrame(s, b)]);
        if (t !== token) return;
        $('waiting').hidden = true;
        recompute(a, b, s, shared);
        return;
      }
    }
    mount(s);
  } catch (e) {
    if (t !== token) return;
    $('waiting').innerHTML =
      'Could not open this scan.<button id="retry" class="primary">Retry</button>' +
      (scene
        ? '<button id="backScene">Keep previous scan</button>'
        : '<button id="fallback">Open another city</button>');
    on('retry', () => loadExample(key));
    if (scene) on('backScene', () => ($('waiting').hidden = true));
    else on('fallback', libraryDialog);
    console.error(e);
  }
}

function sourcesDialog() {
  dialog(
    'Captures & sources',
    '<p>Contains modified Copernicus Sentinel data ' +
      scene.frames.map((f) => year(f.meta.date)).join(', ') +
      '. Natural color and near-infrared are sampled at 10 m. Scene quality is sampled at 20 m.</p><p>Each link opens that observation’s Earth Search metadata. The asset fields include the original GeoTIFFs, projection, scale and offsets.</p>' +
      '<div class="micro">Grid ' +
      scene.grid.tile +
      ' · EPSG ' +
      scene.grid.epsg +
      ' · ' +
      scene.grid.size +
      ' × ' +
      scene.grid.size +
      ' px</div><div class="idlist">' +
      scene.frames
        .map(
          (f) => '<a target="_blank" rel="noopener" href="' + f.meta.source + '">' + f.meta.id + ' ↗</a>',
        )
        .join('') +
      '</div>' +
      '<p style="margin-top:16px">The catalog may have gaps. Each date is a separate capture. No frames were invented between observations.</p>' +
      '<p><a href="https://registry.opendata.aws/sentinel-2-l2a-cogs/" target="_blank" rel="noopener">Sentinel-2 on AWS</a> · <a href="https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice" target="_blank" rel="noopener">Data notice</a></p>',
  );
}
function libraryDialog() {
  stop();
  dialog(
    'Scan library',
    '<p>Open a real comparison, then pick a year to check what happened in between.</p>' +
      Object.entries(cityDefs)
        .map(
          ([k, v]) =>
            '<button class="location ' +
            (scene?.key === k ? 'current' : '') +
            '" data-scene="' +
            k +
            '"><img class="mini" width="70" height="50" alt="" src="data/' +
            k +
            '/thumb.jpg"><span><b>' +
            v.place +
            '</b><small>' +
            v.title +
            '</small></span>' +
            svg('next') +
            '</button>',
        )
        .join('') +
      '<div id="watched"></div><button id="newFromLibrary" class="border big">' +
      svg('search') +
      'Scan another city</button>',
  );
  for (const el of $('body').querySelectorAll('[data-scene]'))
    el.onclick = () => {
      closeModal();
      updateHash(el.dataset.scene);
      loadExample(el.dataset.scene);
    };
  renderWatch();
  on('newFromLibrary', () => {
    closeModal();
    Atlas.find();
  });
}
on('library', libraryDialog);
on('layersBtn', () => {
  if (!scene) return;
  dialog(
    'Image layers',
    '<p>Switch the view for both dates. The detector always uses all four bands.</p>' +
      [
        ['true', 'True color', 'Red, green and blue with a fixed display curve.'],
        [
          'infrared',
          'False-color infrared',
          'Near-infrared appears red. Healthy foliage often stands out.',
        ],
        [
          'vegetation',
          'Vegetation index (NDVI)',
          'Green for higher values, sand for low values and blue for negative values.',
        ],
      ]
        .map(
          ([k, title, msg]) =>
            '<button data-band="' +
            k +
            '" class="location ' +
            (band === k ? 'current' : '') +
            '"><span><b>' +
            title +
            '</b><small>' +
            msg +
            '</small></span>' +
            svg('next') +
            '</button>',
        )
        .join(''),
  );
  for (const el of document.querySelectorAll('[data-band]'))
    el.onclick = () => {
      stop();
      band = el.dataset.band;
      cache.clear();
      closeModal();
      renderSide();
      film();
      repaint();
    };
});
function updateHash(key) {
  history.replaceState(null, '', location.pathname + location.search + '#' + key);
}
function cancelJob() {
  if (job) {
    job.terminate();
    job = null;
  }
}

const seasons = ['Jan – Mar', 'Apr – Jun', 'Jul – Sep', 'Oct – Dec'];
const selectOpt = (v, t, p) =>
  '<option value="' + v + '" ' + (v === p ? 'selected' : '') + '>' + esc(t) + '</option>';
const yearsList = () =>
  Array.from({ length: Math.max(1, new Date().getUTCFullYear() - 2018) }, (_, i) => i + 2019);
const selects = (values, first, last) =>
  '<div class="option">' +
  [
    ['firstYear', 'Before', first],
    ['lastYear', 'After', last],
  ]
    .map(
      ([id, label, value]) =>
        '<div><label for="' +
        id +
        '">' +
        label +
        '</label><select id="' +
        id +
        '">' +
        values.map((v) => selectOpt(v, v, value)).join('') +
        '</select></div>',
    )
    .join('') +
  '</div>';
const alertText = (t) => {
  $('warn').hidden = false;
  $('warn').textContent = t;
};
let places = null;
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const normalized = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0080-\uffff]+/gu, ' ')
    .trim();
function userPoint(text) {
  const match = text.match(/^\s*(-?(?:\d+\.?\d*|\.\d+))\s*[,; ]\s*(-?(?:\d+\.?\d*|\.\d+))\s*$/);
  if (!match) return null;
  return {
    lat: +match[1],
    lon: +match[2],
    place: 'Custom area',
    country: coordinate([+match[2], +match[1]]),
  };
}
const locationLabel = ([name, country, lat, lon, region]) => ({
  place: name,
  country: (region ? region + ', ' : '') + regionNames.of(country),
  lat,
  lon,
});
function newDialog(seed = null, asRecent = false) {
  stop();
  dialog(
    'New satellite scan',
    '<p>Search a city or paste latitude, longitude. The two images come from the same quarter in different years.</p>' +
      '<form id="scanForm"><label class="micro" for="query">City or coordinates</label><input type="text" id="query" maxlength="100" autocomplete="off" placeholder="Try Oklahoma City or 35.23, -97.44"><div id="searchResults" role="group" aria-label="Matching locations"></div><p id="chosen" class="sub"></p>' +
      '<label class="recent"><input id="recent" type="checkbox">Recent check · this quarter vs last year</label>' +
      selects(yearsList(), seed?.years?.[0] || 2019, seed?.years?.[1] || 2025) +
      '<div class="option"><div><label for="season">Quarter</label><select id="season">' +
      seasons.map((s, i) => selectOpt(1 + 3 * i, s, seed?.month || 4)).join('') +
      '</select></div>' +
      '<div><label for="extent">Scan width</label><select id="extent">' +
      [512, 768, 1024, 2048]
        .map((n) => selectOpt(n, (n / 100).toFixed(2) + ' km', seed?.size || 768))
        .join('') +
      '</select></div></div>' +
      '<p class="sub">This advanced form looks up cities locally. The search sends coordinates and dates to Earth Search and reads image tiles from AWS. <span id="sizeHint"></span> Clouds and archive gaps may prevent a match. Recent checks prefer the latest clear pass from a sample of this quarter’s captures.</p>' +
      '<p class="alert" id="warn" role="alert" hidden></p><button class="primary big" id="runScan" type="submit">' +
      svg('cross') +
      'Scan this area</button></form>' +
      '<button class="alt" id="browse">' +
      svg('grid') +
      'Open one of seven example scans</button>',
  );
  const input = $('query');
  let selected = null,
    results = [];
  const now = new Date(),
    thisYear = now.getUTCFullYear(),
    quarter = 1 + 3 * Math.floor(now.getUTCMonth() / 3);
  const recent = $('recent');
  const adjust = () => {
    $('firstYear').disabled = $('lastYear').disabled = $('season').disabled = recent.checked;
    if (recent.checked) {
      $('firstYear').value = thisYear - 1;
      $('lastYear').value = thisYear;
      $('season').value = quarter;
    }
    const wide = +$('extent').value === 2048;
    $('sizeHint').textContent = wide
      ? 'Wide scan · 419 km². Allow up to 140 MB, extra memory and a longer wait. Desktop recommended.'
      : 'Typical transfer 10–60 MB.';
  };
  recent.checked = asRecent;
  recent.onchange = adjust;
  $('extent').onchange = adjust;
  adjust();
  const choosePlace = (p) => {
    selected = p;
    input.value = p.place === 'Custom area' ? [p.lat, p.lon].join(', ') : p.place + ', ' + p.country;
    $('chosen').textContent = coordinate([p.lon, p.lat], 5);
    $('searchResults').replaceChildren();
    $('warn').hidden = true;
  };
  if (seed) choosePlace(seed);
  else input.focus();
  const search = () => {
    if ($('query') !== input || selected) return;
    $('warn').hidden = true;
    results = [];
    const raw = input.value.trim(),
      point = userPoint(raw),
      q = normalized(raw);
    if (point) {
      $('chosen').textContent = 'Coordinate pair entered';
      $('searchResults').replaceChildren();
      return;
    }
    if (q.length < 2) {
      $('chosen').textContent = '';
      $('searchResults').replaceChildren();
      return;
    }
    if (!places) {
      $('chosen').textContent = 'Loading city index…';
      return;
    }
    const parts = q.split(' ');
    const start = places.filter(
      (p) =>
        (p.key.startsWith(parts[0]) || p.alias.startsWith(parts[0])) &&
        parts.every((k) => p.key.includes(k)),
    );
    results = start
      .sort((a, b) => Number(b.exact === q) - Number(a.exact === q))
      .slice(0, 6)
      .map((p) => locationLabel(p.data));
    $('chosen').textContent = results.length ? '' : 'No match. Try a nearby city or paste coordinates.';
    $('searchResults').innerHTML = results
      .map(
        (p, i) =>
          '<button class="location" data-city="' +
          i +
          '" type="button">' +
          svg('pin') +
          '<span><b>' +
          esc(p.place) +
          '</b><small>' +
          esc(p.country) +
          ' · ' +
          coordinate([p.lon, p.lat], 2) +
          '</small></span></button>',
      )
      .join('');
    for (const el of $('searchResults').children) el.onclick = () => choosePlace(results[+el.dataset.city]);
  };
  input.addEventListener('input', () => {
    selected = null;
    search();
  });
  on('browse', libraryDialog);
  if (!places)
    Earth.asset('data/places.json')
      .then((list) => {
        places = list.map((data) => {
          const [name, country, , , region, alias] = data;
          return {
            exact: normalized(name),
            alias: normalized(alias || ''),
            key: normalized([name, alias, region, country].join(' ')),
            data,
          };
        });
        search();
      })
      .catch(() => {
        if ($('query') === input) alertText('City lookup is offline. Coordinates still work.');
      });
  $('scanForm').onsubmit = (e) => {
    e.preventDefault();
    let p = selected || userPoint(input.value);
    if (!p && results.length > 1) {
      const exact = results.filter((city) => normalized(city.place) === normalized(input.value));
      if (exact.length === 1) p = exact[0];
    }
    if (!p && results.length === 1) {
      choosePlace(results[0]);
      p = results[0];
    }
    if (!p) {
      alertText(
        results.length
          ? 'Select the city you mean from the list.'
          : 'Choose a city or enter latitude, longitude.',
      );
      return;
    }
    const a = +$('firstYear').value,
      b = +$('lastYear').value,
      month = +$('season').value;
    if (a >= b) {
      alertText('Choose an earlier year for Before than for After.');
      return;
    }
    if (p.lat > 83 || p.lat < -79 || Math.abs(p.lon) >= 179.9) {
      alertText('Use a land location between 79° S and 83° N, away from the date line.');
      return;
    }
    if (Date.UTC(b, month - 1) > Date.now()) {
      alertText('This quarter has not started yet. Choose an earlier date.');
      return;
    }
    runRemote(
      {
        lat: p.lat,
        lon: p.lon,
        years: [a, b],
        month,
        size: +$('extent').value,
        snap: false,
        recent: recent.checked,
      },
      p,
    );
  };
}
on('newScan', () => Atlas.back());
function working(text) {
  dialog(
    'Analyzing imagery',
    '<div id="progress" role="status"><p id="taskText">' +
      esc(text) +
      '</p><progress></progress><p class="sub">You can cancel at any time. The current comparison stays available.</p></div><button id="stopJob" class="border big">Cancel</button>',
  );
  on('stopJob', () => {
    cancelJob();
    closeModal();
  });
}
function runJob(data, onDone, failAction, failLabel = 'Adjust scan') {
  cancelJob();
  stop();
  ++token;
  working('Preparing image comparison…');
  let wk;
  function failed(text) {
    if (wk && wk !== job) return;
    cancelJob();
    dialog(
      'Scan unavailable',
      '<p class="alert" id="jobError" role="alert">' +
        esc(text) +
        '</p><button id="adjust" class="primary big">' +
        esc(failLabel) +
        '</button><button class="alt" id="restore">Back to the map</button>',
    );
    on('adjust', failAction);
    on('restore', closeModal);
  }
  try {
    wk = new Worker('worker.js?v=2');
    job = wk;
  } catch (e) {
    failed('This browser could not start a worker. Open the hosted app in a current browser.');
    return;
  }
  wk.onmessage = ({ data: r }) => {
    if (wk !== job) return;
    if (r.event === 'progress') {
      $('taskText').textContent = r.text;
      return;
    }
    if (r.event === 'fail') {
      failed(r.text);
      return;
    }
    try {
      onDone(r);
      cancelJob();
      closeModal();
    } catch (e) {
      failed(e.message);
    }
  };
  wk.onerror = (e) => failed(e.message || 'The analysis worker stopped. Try a smaller area.');
  wk.postMessage(data);
}
function runRemote(config, p, shared = null) {
  runJob(
    { kind: 'scan', config },
    (r) => {
      const s = {
        info: { place: p.place, country: p.country, light: 1, zoom: 2.7, point: 0 },
        lat: config.lat,
        lon: config.lon,
        month: config.month,
        config,
        grid: r.grid,
        frames: r.frames,
        a: r.frames[0],
        b: r.frames[1],
        bytes: r.bytes,
        meta: r.meta,
        shared,
      };
      mount(s);
      if (!shared) updateHash('custom');
      toast('Scan ready · ' + km(r.meta.offsets.validCount) + ' clear');
    },
    () => newDialog({ ...p, size: config.size }, !!config.recent),
  );
}
function recompute(a, b, s = scene, shared = null) {
  const same = a === s.a && b === s.b,
    old = s.meta.count;
  runJob(
    {
      kind: 'rerun',
      pair: {
        grid: s.grid,
        frames: [
          { meta: a.meta, data: a.data },
          { meta: b.meta, data: b.data },
        ],
      },
    },
    (r) => {
      const m = { ...s, shared, a, b, bytes: r.bytes, meta: r.meta };
      if (!same)
        m.info = {
          ...s.info,
          point:
            s.key && year(a.meta.date) === 2019 && year(b.meta.date) === 2025 ? cityDefs[s.key].point : 0,
        };
      mount(m, !same);
      if (!shared) updateHash(s.key || 'custom');
      toast(
        (same && old === r.meta.count ? 'Same flagged pixel count' : 'Comparison ready') +
          ' · ' +
          fmt(r.meta.count, 0) +
          ' pixels · ' +
          (r.accelerated ? 'WebAssembly' : 'JavaScript'),
      );
    },
    () => datesDialog(),
    'Review dates',
  );
}
async function compareYears(a, b) {
  const s = scene;
  working('Loading both dates…');
  const t = ++token;
  try {
    await Promise.all([loadFrame(s, a), loadFrame(s, b)]);
    if (t === token && $('modal').open && $('taskText') && !job) recompute(a, b, s);
  } catch (e) {
    closeModal();
    toast(e.message);
  }
}
function datesDialog() {
  if (!scene) return;
  stop();
  const s = scene,
    years = s.frames.map((f) => year(f.meta.date)),
    missing = yearsList().filter((y) => !years.includes(y));
  dialog(
    'Change comparison dates',
    '<p>Rerun the detector on two captures from this scan. Each image comes from ' +
      seasons[(s.month - 1) / 3] +
      '.</p>' +
      selects(years, year(s.a.meta.date), year(s.b.meta.date)) +
      '<p id="warn" class="alert" role="alert" hidden></p><button id="redo" class="big primary">Compare selected years</button>' +
      (missing.length
        ? '<h3>Check another year</h3><p class="sub">Look for another clear capture in the same quarter. Reads public Sentinel-2 tiles, typically 5–30 MB. Some 2022 dates are missing from Collection 1.</p><div class="option"><div><select aria-label="New observation year" id="additional">' +
          missing.map((y) => selectOpt(y, y, missing.at(-1))).join('') +
          '</select></div><button id="loadExtra" class="border">' +
          svg('plus') +
          'Add capture</button></div>'
        : '') +
      '<button class="alt" id="dataSources">Captures &amp; sources ' +
      svg('open') +
      '</button>',
  );
  on('redo', () => {
    const [a, b] = ['firstYear', 'lastYear'].map((id) =>
      s.frames.find((f) => year(f.meta.date) === +$(id).value),
    );
    if (a.meta.date >= b.meta.date) {
      alertText('Before must come earlier than After.');
      return;
    }
    compareYears(a, b);
  });
  if (missing.length)
    on('loadExtra', () => {
      const y = +$('additional').value;
      runJob(
        { kind: 'extra', grid: s.grid, lat: s.lat, lon: s.lon, month: s.month, year: y },
        (r) => {
          s.frames.push(r.frame);
          s.frames.sort((a, b) => a.meta.date.localeCompare(b.meta.date));
          film();
          displayFrame(r.frame);
          toast('Capture added. Choose Change dates to compare it.');
        },
        datesDialog,
        'Review dates',
      );
    });
  on('dataSources', sourcesDialog);
}
on('chooseDates', datesDialog);

function shareURL() {
  const q = new URLSearchParams({
    study: scene.key || 'scan',
    x: view.x.toFixed(2),
    y: view.y.toFixed(2),
    z: view.scale.toFixed(3),
    cut: view.split.toFixed(3),
    mask: +showMask,
    pins: +showPins,
    layer: band,
    rank: method,
  });
  if (focus) q.set('focus', [focus.x, focus.y, focus.index].join(','));
  q.set(
    'years',
    pair()
      .map((f) => year(f.meta.date))
      .join(','),
  );
  if (!scene.key || pair().some((f) => !f.packaged)) {
    q.set('study', 'scan');
    q.set('loc', [scene.lat, scene.lon].join(','));
    q.set('size', scene.grid.size);
    q.set('q', scene.month);
    q.set(
      'ids',
      pair()
        .map((f) => f.meta.id)
        .join(','),
    );
  }
  return location.origin + location.pathname + '#' + q;
}
function parseShared(q) {
  const num = (k, a, b) => {
    const row = q.get(k);
    if (!row || !Number.isFinite(+row) || +row < a || +row > b) throw Error('Invalid link');
    return +row;
  };
  const pick = (k, list) => (list.includes(q.get(k)) ? q.get(k) : list[0]);
  const years = (q.get('years') || '').split(',').map(Number);
  if (years.length !== 2 || years[0] >= years[1] || years.some((y) => !yearsList().includes(y)))
    throw Error('Invalid dates');
  const loc = (q.get('focus') || '').split(',').map(Number);
  const selected =
    loc.length === 3 &&
    loc.every(Number.isInteger) &&
    loc[0] >= 0 &&
    loc[1] >= 0 &&
    loc[0] < 2048 &&
    loc[1] < 2048 &&
    loc[2] >= -1 &&
    loc[2] <= 4
      ? { x: loc[0], y: loc[1], index: loc[2] }
      : null;
  return {
    years,
    x: num('x', 0, 2048),
    y: num('y', 0, 2048),
    scale: num('z', 1, 8),
    split: num('cut', 0, 1),
    rank: pick('rank', ['model', 'simple', 'patches']),
    layer: pick('layer', ['true', 'infrared', 'vegetation']),
    mask: q.get('mask') === '1',
    pins: q.get('pins') === '1',
    focus: selected,
  };
}
async function openApp() {
  const raw = location.hash.slice(1);
  if (!raw || raw === 'custom' || raw.startsWith('map=')) {
    Atlas.open(raw);
    return;
  }
  if (!raw.includes('=')) {
    await loadExample(raw || 'berlin');
    return;
  }
  try {
    const q = new URLSearchParams(raw),
      key = q.get('study'),
      shared = parseShared(q);
    if (Object.hasOwn(cityDefs, key)) {
      await loadExample(key, shared);
      return;
    }
    if (key !== 'scan') throw Error();
    const size = +q.get('size'),
      month = +q.get('q'),
      point = userPoint(q.get('loc') || ''),
      ids = (q.get('ids') || '').split(',');
    if (
      !point ||
      point.lat < -79 ||
      point.lat > 83 ||
      Math.abs(point.lon) >= 179.9 ||
      ![1, 4, 7, 10].includes(month) ||
      ![512, 640, 768, 896, 1024, 2048].includes(size) ||
      ids.length !== 2 ||
      ids.some(
        (id, i) => !Earth.validId.test(id) || id.split('_')[2].slice(0, 4) !== String(shared.years[i]),
      )
    )
      throw Error();
    if (!scene) await loadExample('berlin');
    dialog(
      'Open a shared scan?',
      '<p>This link points to ' +
        coordinate([point.lon, point.lat]) +
        ' in ' +
        shared.years.join(' and ') +
        '. Opening it will fetch the two original scenes from Earth Search and AWS. It can use up to about ' +
        (size === 2048 ? '140' : '60') +
        ' MB.</p><button class="big primary" id="loadShared">Open shared comparison</button><button class="alt" id="stay">Keep current scan</button>',
    );
    on('loadShared', () =>
      runRemote(
        { lat: point.lat, lon: point.lon, size, month, ids, years: shared.years, snap: false },
        point,
        shared,
      ),
    );
    on('stay', closeModal);
  } catch (e) {
    if (!scene) await loadExample('berlin');
    toast('This link was incomplete. Open a scan from the library.');
  }
}
window.addEventListener('hashchange', openApp);

function savedAreas() {
  try {
    const a = JSON.parse(localStorage.getItem('argus.areas.v1') || '[]');
    return Array.isArray(a)
      ? a
          .filter(
            (p) =>
              p &&
              Number.isFinite(p.lat) &&
              Number.isFinite(p.lon) &&
              typeof p.place === 'string' &&
              typeof p.country === 'string' &&
              [512, 768, 1024, 2048].includes(p.size),
          )
          .slice(0, 50)
      : [];
  } catch (e) {
    return [];
  }
}
function saveWatch() {
  if (!scene) return;
  const { lat, lon, info, grid } = scene;
  const area = {
    lat,
    lon,
    place: info.place,
    country: info.country,
    size: [512, 768, 1024, 2048].includes(grid.size) ? grid.size : 1024,
  };
  const list = savedAreas().filter((x) => x.lat !== lat || x.lon !== lon);
  if (list.length >= 50) {
    dialog('Saved area limit', '<p>Remove an old area from your library before saving another one.</p>');
    return;
  }
  try {
    localStorage.setItem('argus.areas.v1', JSON.stringify([area, ...list]));
  } catch (e) {
    dialog(
      'Storage unavailable',
      '<p>This browser is blocking local saves. Use Share to copy a link instead.</p>',
    );
    return;
  }
  libraryDialog();
  $('watched').scrollIntoView({ block: 'nearest' });
}
function renderWatch() {
  const list = savedAreas(),
    w = $('watched');
  const rows = list
    .map(
      (a, i) =>
        '<div class="watchRow"><button class="location" data-watch="' +
        i +
        '"><span><b>' +
        esc(a.place) +
        '</b><small>' +
        coordinate([a.lon, a.lat]) +
        ' · ' +
        (a.size / 100).toFixed(2) +
        ' km</small></span>' +
        svg('next') +
        '</button><button data-remove="' +
        i +
        '" aria-label="Remove saved area ' +
        (i + 1) +
        '">' +
        svg('close') +
        '</button></div>',
    )
    .join('');
  w.innerHTML =
    '<h3>Saved areas</h3><p class="sub">Saved in this browser only. Select an area to start a recent check. Scans run when you open them.</p>' +
    rows +
    '<button class="alt border" id="keepArea" style="margin-top:10px">Save current area</button>';
  if (!scene || document.body.dataset.view === 'explore') $('keepArea').hidden = true;
  on('keepArea', saveWatch);
  for (const el of w.querySelectorAll('[data-watch]'))
    el.onclick = () => newDialog(list[+el.dataset.watch], true);
  for (const el of w.querySelectorAll('[data-remove]'))
    el.onclick = () => {
      const i = +el.dataset.remove;
      try {
        localStorage.setItem('argus.areas.v1', JSON.stringify(list.filter((_, j) => i !== j)));
        renderWatch();
      } catch (e) {
        el.textContent = 'Storage blocked';
      }
    };
}
