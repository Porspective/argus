const { chromium } = require('playwright'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
// Run a static server first. All browser data is ephemeral.
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'argus-check-'));
console.log('Review captures in', dir);
const base = process.env.ARGUS || 'http://127.0.0.1:8020/';
const issues = [];
async function test() {
  const b = await chromium.launch(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {});
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    p.setDefaultTimeout(45000);
    const logs = (p) => {
      p.on('pageerror', (e) => {
        issues.push(e.message);
        console.log('PAGE', e.message);
      });
      p.on('console', (m) => {
        if (m.type() === 'error') {
          issues.push(m.text().slice(0, 130));
          console.log('ERR', issues.at(-1));
        }
      });
    };
    logs(p);
    const click = (s) => p.locator(s).click(),
      fill = (s, v) => p.fill(s, v),
      text = (s) => p.locator(s).innerText();
    const shot = async (n) => {
      await p.waitForTimeout(150);
      await p.screenshot({ path: path.join(dir, n + '.jpg'), quality: 90 });
    };
    const dialog = async () => p.locator('dialog[open]').waitFor();
    const close = async () => {
      await click('#dismiss');
      await p.locator('dialog[open]').waitFor({ state: 'hidden' });
    };
    const finish = async () => {
      await p.waitForFunction(
        () => !document.querySelector('dialog[open]') || !!document.querySelector('#jobError'),
        undefined,
        { timeout: 60000 },
      );
      if (await p.locator('#jobError').count()) throw Error(await text('#jobError'));
    };
    const ready = async () => {
      await p.locator('#waiting').waitFor({ state: 'hidden' });
      await p.locator('.ranked').first().waitFor();
      await p.waitForFunction(() => scene.frames.every((f) => f.data), undefined, {
        timeout: 70000,
      });
    };
    await p.goto(base + '#berlin');
    await ready();
    const getState = async () =>
      p.evaluate(() => ({
        scope: scene.key,
        place: scene.info.place,
        focus,
        point: coord(focus),
        count: scene.meta.count,
        zoom: view.scale,
        y: scene.b.meta.date,
        band,
        mode,
        method,
        showMask,
        split: view.split,
      }));
    assert.equal((await getState()).count, 21196);
    console.log('loaded', await getState());
    await shot('finalhome');
    await p.selectOption('#rank', 'patches');
    assert.equal((await getState()).method, 'patches');
    console.log('patches', await p.evaluate(() => rows().map((r) => r.size)));
    await click('[data-hit="0"]');
    await shot('patchcheck');
    assert.match(await text('#results'), /Whole patch/);
    await click('#findings');
    await p.selectOption('#rank', 'model');
    await click('#mask');
    await click('#saveWatch');
    assert.equal(await p.locator('[data-watch]').count(), 1);
    await click('[data-watch="0"]');
    assert(await p.isChecked('#recent'));
    await close();
    await click('#library');
    await click('[data-remove="0"]');
    assert.equal(await p.locator('[data-watch]').count(), 0);
    await close();
    await click('#locate');
    await click('#after');
    assert.equal((await getState()).mode, 'after');
    await click('#before');
    await click('#compare');
    const d = await p.locator('#grip').boundingBox();
    await p.mouse.move(d.x + 12, d.y + 18);
    await p.mouse.down();
    await p.mouse.move(d.x + 180, d.y + 18, { steps: 10 });
    await p.mouse.up();
    assert((await getState()).split > 0.48);
    await p.focus('#grip');
    await p.keyboard.press('ArrowLeft');
    await click('#zoomIn');
    await click('#fitMap');
    assert.equal((await getState()).zoom, 1);
    await click('#locate');
    await click('#markers');
    await click('#mask');
    await click('#layersBtn');
    await click('[data-band="infrared"]');
    await shot('infrared');
    await click('#timeline button:nth-child(2)');
    await p.waitForTimeout(100);
    assert.equal((await getState()).mode, 'single');
    await click('#playBtn');
    await p.waitForTimeout(1220);
    await click('#playBtn');
    await click('#compare');
    await click('#markers');
    await click('[data-hit="1"]');
    await p.locator('#history').waitFor();
    await shot('inspect');
    await click('#recheck');
    await finish();
    await ready();
    assert.equal((await getState()).count, 21196);
    console.log('wasm replay', await text('#notice'));
    await click('#chooseDates');
    await p.selectOption('#firstYear', '2026');
    await click('#redo');
    assert.match(await text('#warn'), /earlier/);
    await p.selectOption('#firstYear', '2021');
    await click('#redo');
    await finish();
    console.log('new pair', await getState());
    await click('#library');
    await shot('library');
    await click('[data-scene=berlin]');
    await ready();
    await click('#mask');
    await click('#shareBtn');
    const url = await p.inputValue('#shareURL');
    await close();
    // The southeast quadrant of a large scan exceeds the old 1024-cell bound.
    assert.deepEqual(
      await p.evaluate((link) => {
        const q = new URLSearchParams(new URL(link).hash.slice(1));
        q.set('x', '1487.25');
        q.set('y', '1612.5');
        q.set('size', '2048');
        const v = parseShared(q);
        return [v.x, v.y];
      }, url),
      [1487.25, 1612.5],
    );
    await p.goto(url);
    await p.waitForFunction(() => showMask && !!scene);
    await ready();
    assert((await getState()).showMask);
    await click('#exportBtn');
    await dialog();
    await shot('export');
    for (const [selector, ext] of [
      ['#saveCard', 'png'],
      ['#saveGeo', 'geojson'],
      ['#saveTiff', 'tif'],
    ]) {
      const [dl] = await Promise.all([p.waitForEvent('download'), click(selector)]);
      const target = path.join(dir, 'export.' + ext);
      await dl.saveAs(target);
      const data = fs.readFileSync(target);
      if (ext === 'geojson') assert.equal(JSON.parse(data).type, 'FeatureCollection');
      if (ext === 'tif') assert.equal(data.readUInt32LE(0), 0x002a4949);
      if (ext === 'png') assert.equal(data.toString('ascii', 1, 4), 'PNG');
    }
    await close();
    await click('#method');
    await p.locator('#showSourceList').waitFor();
    assert.match(await text('#body'), /36 \/ 50/);
    await shot('method');
    await click('#showSourceList');
    assert.equal(await p.locator('.idlist a').count(), 7);
    await close();
    await click('#newScan');
    await click('#tuneMap');
    await fill('#query', 'Oklahoma City');
    await p.locator('[data-city="0"]').waitFor();
    await shot('lookup');
    await fill('#query', '94, 0');
    await click('#runScan');
    assert.match(await text('#warn'), /land location/);
    await fill('#query', '35.4, -97.4');
    await click('#runScan');
    await click('#stopJob');
    assert.equal((await getState()).scope, 'berlin');
    await click('#startHere');
    await ready();
    for (const key of ['nyc', 'hk', 'austin', 'vegas', 'norman', 'phoenix']) {
      await click('#library');
      await click('[data-scene="' + key + '"]');
      await ready();
      await shot('scene-' + key);
      console.log(
        key,
        await p.evaluate(() => [scene.meta.count, scene.frames.length, detail(focus).label]),
      );
      assert.equal((await getState()).scope, key);
    }
    await p.selectOption('#rank', 'simple');
    assert.equal((await getState()).method, 'simple');
    await click('#mask');
    await click('#map', { position: { x: 245, y: 201 } });
    const ph = await b.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    logs(ph);
    ph.setDefaultTimeout(45000);
    await ph.goto(base + '#berlin');
    await ph.locator('#waiting').waitFor({ state: 'hidden' });
    await ph.tap('#before');
    await ph.tap('#compare');
    await ph.tap('#library');
    await ph.tap('[data-scene=vegas]');
    await ph.waitForFunction(() => scene?.key === 'vegas');
    for (const w of [320, 375, 390, 540, 720, 840, 841, 860, 960, 971, 1024, 1330]) {
      await ph.setViewportSize({ width: w, height: w < 500 ? 720 : 810 });
      await ph.waitForTimeout(130);
      const metrics = await ph.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
        document.querySelector('#timeline').scrollWidth,
        document.querySelector('#timeline').clientWidth,
      ]);
      assert(
        metrics[0] <= metrics[1] + 1 && metrics[2] <= metrics[3] + 1,
        'overflow ' + w + ': ' + metrics,
      );
    }
    await ph.setViewportSize({ width: 390, height: 844 });
    await ph.tap('#mask');
    await ph.tap('#after');
    await ph.tap('#compare');
    await ph.tap('#evidence');
    await ph.tap('#exportBtn');
    await ph.screenshot({ path: path.join(dir, 'mobileexport.jpg') });
    await ph.tap('#dismiss');
    await ph.tap('#newScan');
    await ph.tap('#tuneMap');
    await ph.fill('#query', 'Norman');
    await ph.locator('[data-city="0"]').waitFor();
    await ph.screenshot({ path: path.join(dir, 'phoneform.jpg') });
    await ph.tap('[data-city="0"]');
    await ph.tap('#dismiss');
    console.log('phone + layout widths passed');
    assert.deepEqual(issues, []);
  } finally {
    await b.close();
  }
}
test().catch((e) => {
  console.error(e.message, e.stack.slice(-360));
  process.exitCode = 1;
});
