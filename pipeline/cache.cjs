/* Build the optional instant opening view. Pass a directory of packed capture
   bytes (5 separate 8-bit planes per .raw) and an output file prefix. */
const fs = require('node:fs'),
  path = require('node:path');
const A = require('../docs/analyze.js'),
  F = require('../docs/field.js');
const model = require('../docs/model.json');
const wasm = new WebAssembly.Instance(
  new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../docs/trees.wasm'))),
).exports;
const [a, b, prefix] = process.argv.slice(2),
  before = fs.readFileSync(a),
  after = fs.readFileSync(b);
const w = Math.sqrt(before.length / 5);
if (before.length !== after.length || !Number.isInteger(w)) throw Error('Mismatched rasters');
const { bytes, meta } = F.encode(A.scan(before, after, w, w, model, wasm), model);
fs.writeFileSync(prefix + '.json', JSON.stringify({ ...meta, model: model.version }, null, 1) + '\n');
fs.writeFileSync(prefix + '.rgb', bytes);
