/* Real worker, map and UI. External requests are blocked. No live permit calls. */
'use strict';
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const origin = process.env.ARGUS || 'http://127.0.0.1:8020/';
const url = new URL(origin);
const link = (k) => origin + '#map=35.241055,-97.479505&at=' + k + '&growth=512&mode=next';
async function run() {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1300, height: 860 }, reducedMotion: 'reduce' });
    const errors = [],
      other = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    p.setDefaultTimeout(30000);
    await p.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin === url.origin || u.protocol === 'blob:') return r.continue();
      other.push(u.hostname);
      if (u.hostname.includes('annual-lulc'))
        return r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
      return r.abort();
    });
    const open = async (key) => {
      await p.goto(link(key), { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('#growthBody');
    };
    const mode = async (key) => p.click('[data-mode="' + key + '"]');
    await open('norman');
    assert.match(await p.innerText('#growthPane'), /Norman/);
    assert.equal(await p.locator('.growthPin').count(), 3);
    assert.match(await p.innerText('.pastDelta'), /39\.8% → 43\.9%/);
    await p.click('#housingCompare summary');
    await p.waitForSelector('#housingCompare[open]');
    assert.match(await p.innerText('#housingCompare'), /Cleveland County/);
    assert.match(await p.innerText('#housingTip'), /8 to 227/);
    const housingOriginal = await p.innerText('#housingTip');
    await p.click('#directions');
    assert.equal(await p.locator('.sectorTable>div').count(), 16);
    await p.click('#dismiss');
    const original = await p.innerText('#areaAdvice');
    await p.selectOption('#growthLens', 'business');
    assert.notEqual(await p.innerText('#areaAdvice'), original);
    assert.notEqual(housingOriginal, await p.innerText('#housingTip'));
    await p.waitForURL(/lens=business&housing=1/);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#housingCompare[open]');
    assert.equal(await p.inputValue('#growthLens'), 'business');
    const pixel = () => p.evaluate(() => document.querySelector('#zones').toDataURL().slice(-1800));
    await mode('past');
    assert.equal(await p.innerText('#growthYearText'), 'Lasting change');
    const a = await pixel();
    await p.focus('#growthYear');
    await p.keyboard.press('Home');
    assert.equal(await p.innerText('#growthYearText'), '2017');
    assert.notEqual(await pixel(), a);
    await p.click('#growthPlay');
    await p.waitForFunction(() => document.querySelector('#growthYearText')?.innerText === '2019');
    await p.click('#growthPlay');
    await p.click('#growthReset');
    assert.equal(await pixel(), a);
    await mode('test');
    assert.match(await p.innerText('.testSummary'), /786 of 2,441/);
    await p.click('#showTrials');
    await p.waitForSelector('#cityResults tbody tr');
    assert.equal(await p.locator('#cityResults tbody tr').count(), 25);
    await p.click('#dismiss');
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('#growthExport')]);
    const geo = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    assert.equal(geo.type, 'FeatureCollection');
    assert.equal(geo.history.length, 9);
    assert.equal(geo.housing.fips, '40027');
    assert.equal(geo.housing.janOct[2].units, 837);
    assert.equal(geo.local_test.hits, 786);
    assert.equal(geo.features.filter((f) => f.properties.kind === 'area').length, 3);
    assert.equal(
      geo.features.reduce((s, f) => s + (f.properties.replay_observed_gains || 0), 0),
      2441,
    );
    await p.click('#growthHow');
    assert.match(await p.innerText('#body'), /20\.48 km/);
    await p.click('#dismiss');
    await mode('next');
    await p.click('.growthPin:first-of-type');
    assert(await p.isVisible('#growthScan'));
    await p.click('#growthScan');
    assert.match(await p.innerText('#selection h1'), /Area 1 near Norman/);
    assert.equal(await p.inputValue('#mapWidth'), '512');
    console.log(
      'Real growth model, direction details, advice, all three modes, annual playback, download and handoff passed.',
    );
    await open('vegas');
    await p.waitForSelector('.areaWarning');
    assert.match(await p.innerText('.areaWarning'), /better than the AI/);
    await open('austin');
    await p.waitForSelector('#getRecords');
    await p.click('#getRecords');
    await p.waitForSelector('.permitCheck [role=alert]');
    assert(await p.isVisible('.growthLead'));
    await p.fill('#where', 'Marietta OK');
    await p.waitForSelector('#placeOpt0');
    await p.click('#placeOpt0');
    await p.waitForSelector('#growthRetry');
    assert.match(await p.innerText('.growthHeading h2'), /Marietta/);
    await p.fill('#where', '臺北');
    await p.waitForFunction(() => document.querySelector('#placeOpt0 b')?.textContent === 'Taipei');
    await p.fill('#where', '東京');
    await p.waitForFunction(() => document.querySelector('#placeOpt0 b')?.textContent === 'Tokyo');
    await p.press('#where', 'Escape');
    await p.click('#growthBack');
    assert.equal(await p.innerText('#selection h1'), 'Marietta');
    console.log(
      'Baseline warning, permit outage, annual map failure, Unicode names and retry navigation passed.',
    );
    await open('norman');
    for (const [width, height] of [
      [1360, 800],
      [850, 750],
      [768, 1024],
      [667, 375],
      [430, 910],
      [390, 844],
      [320, 640],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(250);
      await p.click('#growthFit');
      const metrics = await p.evaluate(() => {
        const rect = (q) => document.querySelector(q).getBoundingClientRect().toJSON();
        return {
          page: document.documentElement.scrollWidth,
          panel: rect('#growthPane'),
          legend: rect('#zoneLegend'),
          fit: rect('#growthFit'),
          details:
            document.querySelector('#growthBody').scrollWidth -
            document.querySelector('#growthBody').clientWidth,
        };
      });
      assert.equal(metrics.page, width);
      assert(
        metrics.panel.left >= 0 && metrics.panel.right <= width + 1 && metrics.panel.bottom <= height + 1,
        JSON.stringify(metrics),
      );
      assert(metrics.fit.right <= width + 1 && metrics.fit.left >= 0, JSON.stringify(metrics));
      assert(metrics.details <= 1, JSON.stringify(metrics));
      await mode('past');
      await p.click('#growthPlay');
      await mode('test');
      await mode('next');
    }
    await p.click('#growthBack');
    assert(await p.isVisible('#growthOpen'));
    assert.deepEqual(errors, []);
    assert(!other.includes('photon.komoot.io'));
    console.log('Desktop, portrait, landscape, small phone, keyboard and no unrequested geocoding passed.');
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
