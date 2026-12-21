// Deterministic UI checks. No requests to the public geocoder or tile servers.
// Set ARGUS to a local server rooted at docs. Browser storage is ephemeral.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const origin = process.env.ARGUS || 'http://127.0.0.1:8020/';
async function checks() {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 850, height: 760 }, reducedMotion: 'reduce' });
    p.setDefaultTimeout(35000);
    const failures = [],
      queries = [];
    p.on('pageerror', (e) => failures.push(e.message));
    const pin = () => p.locator('#selection h1').innerText();
    const enter = async (q) => {
      await p.fill('#where', q);
      await p.press('#where', 'Enter');
    };
    await p.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (u.origin === new URL(origin).origin || u.protocol === 'blob:') return r.continue();
      if (u.hostname !== 'photon.komoot.io') return r.abort();
      const q = u.searchParams.get('q');
      queries.push(q);
      if (q === 'missing')
        return r.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' } });
      const f = (name, lon, lat) => ({
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { name, type: 'house', country: 'Test' },
      });
      return r.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: {
          features: [
            f('Invalid', 11, 100),
            f('First & <em>example</em>', -97.44, 35.2),
            f('Second match', -97.4, 35.25),
          ],
        },
      });
    });
    await p.goto(origin);
    await p.waitForSelector('#mapMark', { state: 'attached' });
    await p.waitForFunction(() => !document.querySelector('#mapMark').hidden);
    assert.equal(await pin(), 'Little Island');
    await p.fill('#where', 'Tulsa');
    await p.waitForSelector('[data-result="0"]');
    assert.equal(queries.length, 0);
    await p.press('#where', 'ArrowDown');
    await p.press('#where', 'Enter');
    assert.equal(await pin(), 'Tulsa');
    await enter('35.2, -97.4');
    assert.equal(await pin(), 'Coordinates');
    assert.equal(queries.length, 0);
    await enter('95, -97.4');
    assert.match(await p.innerText('#searchFoot'), /bounds/);
    await enter('example');
    await p.waitForFunction(() => document.querySelector('#selection h1').innerText.includes('First'));
    assert.equal(await pin(), 'First & <em>example</em>');
    assert.equal(await p.locator('#selection em').count(), 0);
    await p.click('#where');
    await p.click('#placeOpt1');
    assert.equal(await pin(), 'Second match');
    await p.click('#remember');
    await p.click('#exploreBtn');
    await p.waitForSelector('[data-watch="0"]');
    await p.click('[data-remove="0"]');
    await p.click('#dismiss');
    await enter('example');
    await p.waitForFunction(() => document.querySelector('#selection h1').innerText.includes('First'));
    assert.deepEqual(queries, ['example']);
    await enter('missing');
    await p.waitForFunction(() => document.querySelector('#searchFoot').textContent.includes('offline'));
    await p.press('#where', 'Escape');
    await p.click('#brand');
    await p.setViewportSize({ width: 320, height: 640 });
    await p.waitForFunction(
      () => Math.abs(document.querySelector('#mapMark').getBoundingClientRect().x - innerWidth * 0.5) < 2,
    );
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320);
    await p.click('#startHere');
    await p.locator('.ranked').first().waitFor();
    assert.equal(await p.innerText('#place'), 'Little Island');
    await p.click('#newScan');
    assert.equal(await pin(), 'Little Island');
    assert.deepEqual(failures, []);
    console.log(
      'Local suggestions, coordinate bounds, mock results, escaping, alternatives, cache, saved places, offline response, breakpoint and comparison passed.',
    );
  } finally {
    await browser.close();
  }
}
checks().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
