'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('../docs/housing.js');
const index = require('../docs/data/housing/index.json');
const tile = (key) => require('../docs/data/housing/' + key + '.json');
function at(lat, lon) {
  const pin = { lat, lon };
  assert(H.possible(pin));
  return H.locate(tile(H.key(pin)), pin);
}

test('Census BPS periods align across county files, without double counting border regions', () => {
  const history = new Map(),
    names = new Map();
  for (const key of index.tiles) {
    for (const [id, [name, values, polygons]] of Object.entries(tile(key))) {
      assert.match(id, /^[0-9]{5}$/);
      assert.notEqual(id.slice(-3), '000');
      assert.equal(values.length, 6);
      if (history.has(id)) {
        assert.equal(name, names.get(id));
        assert.deepEqual(values, history.get(id));
      }
      history.set(id, values);
      names.set(id, name);
      for (const [box, rings] of polygons) {
        assert.ok(box.length === 4 && box.every(Number.isSafeInteger) && box[2] >= box[0] && box[3] >= box[1]);
        for (const ring of rings)
          assert.ok(ring.length >= 6 && ring.length % 2 === 0 && ring.every(Number.isSafeInteger));
      }
    }
  }
  const complete = [...history].filter(([, values]) => values.every(Boolean));
  assert.equal(history.size, index.covered);
  assert.equal(history.size, 3025);
  assert.equal(complete.length, index.complete);
  assert.equal(complete.length, 3013);
  for (const [id, values] of complete) {
    const r = H.summarize(id, names.get(id), values);
    for (const row of [...r.annual, ...r.janOct]) {
      assert.equal(row.units, row.single + row.twoToFour + row.fivePlus);
      assert.equal(row.units, row.reported + row.imputed);
      assert.ok(row.imputed >= 0);
    }
  }
});

test('same months and counties selected by geography, including crossing the county line inside OKC', () => {
  const c = at(35.241055, -97.479505);
  assert.equal(c.name, 'Cleveland County, OK');
  assert.deepEqual(
    c.janOct.map((v) => v.units),
    [507, 436, 837],
  );
  assert.deepEqual(
    c.janOct.map((v) => v.fivePlus),
    [12, 8, 227],
  );
  assert.equal(c.diff, 401);
  assert.equal(c.janOct[1].imputed, 6);
  assert.equal(c.janOct[2].imputed, 0);
  assert.deepEqual(
    c.annual.map((v) => v.units),
    [577, 585, 590],
  );
  assert.equal(Math.round(100 * c.relative), 92);
  const downtown = at(35.46756, -97.51643),
    south = at(35.362, -97.5);
  assert.equal(downtown.fips, '40109');
  assert.equal(south.fips, '40027');
  assert.equal(Math.round(downtown.relative * 100), -14);
  assert.deepEqual(
    downtown.janOct.map((v) => v.units),
    [4624, 5878, 5057],
  );
});

test('coverage in state and county equivalents, limited estimates and excluded countries', () => {
  assert.equal(at(30.223973, -97.614798).name, 'Travis County, TX');
  assert.equal(at(38.92, -77.001).fips, '11001');
  assert.equal(at(19.718, -155.1).fips, '15001');
  assert.equal(at(61.217, -149.9).name, 'Anchorage Municipality, AK');
  assert.equal(at(61.217, -149.9).relative, null);
  assert.equal(at(43.65, -79.38), null);
  assert.equal(H.possible({ lat: 51.5, lon: -0.127 }), false);
  assert.equal(H.possible({ lat: NaN, lon: -90 }), false);
  assert.equal(H.summarize('00001', 'Sample', Array(6).fill([0, 0, 0, 0])).relative, null);
  assert.equal(H.summarize('00001', 'Sample', Array(6).fill(null)), null);
  assert.throws(() => H.summarize('00001', 'Sample', Array(6).fill([1, 1, 1, 8])));
});
test('polygons retain holes, close boundaries abstain', () => {
  const box = [0, 0, 100000, 100000],
    outer = [0, 0, 100000, 0, 0, 100000, -100000, 0],
    hole = [30000, 30000, 40000, 0, 0, 40000, -40000, 0];
  const shape = [[box, [outer, hole]]];
  assert.equal(H.inShape(shape, { lat: 0.2, lon: 0.2 }), 'inside');
  assert.equal(H.inShape(shape, { lat: 0.45, lon: 0.45 }), null);
  assert.equal(H.inShape(shape, { lat: 0.5, lon: 0.299 }), 'edge');
  assert.equal(H.inShape(shape, { lat: 0.995, lon: 0.16 }), 'inside');
  assert.equal(H.inShape(shape, { lat: 0.999, lon: 0.16 }), 'edge');
});
