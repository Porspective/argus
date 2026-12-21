// Byte-oriented bridge for running deployed feature extraction and scoring.
const fs = require('node:fs');
const { features, predict, peaks } = require('../docs/engine.js');
const [mode, W, H, path] = process.argv.slice(2),
  w = +W,
  h = +H,
  n = w * h;
const data = fs.readFileSync(0);
if (data.length !== n * 8) throw Error('Expected two 4-band grids');
const result = features(data.subarray(0, 4 * n), data.subarray(4 * n), w, h);
const write = (arr) => fs.writeSync(1, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
if (mode === 'train') {
  console.error(JSON.stringify(result.names));
  for (const c of result.cols) write(c);
  write(result.raw);
} else {
  const model = JSON.parse(fs.readFileSync(path, 'utf8'));
  const field = predict(result.cols, model);
  if (process.env.ARGUS_VERIFY_WASM === '1') {
    const { compute } = require('../docs/analyze.js');
    const bin = fs.readFileSync(require('node:path').join(__dirname, '../docs/trees.wasm'));
    const wasm = new WebAssembly.Instance(new WebAssembly.Module(bin)).exports;
    const valid = new Uint8Array(n).fill(1);
    const fast = compute(data.subarray(0, 4 * n), data.subarray(4 * n), w, h, model, wasm, valid);
    for (let i = 0; i < n; i++) {
      if (fast.field[i] !== field[i] || fast.rgb[i] !== result.raw[i])
        throw Error('Mismatch at ' + i + ' of ' + n + ' : ' + fast.field[i] + ' vs ' + field[i]);
    }
  }
  console.error(JSON.stringify({ model: peaks(field, w, h), baseline: peaks(result.raw, w, h) }));
  write(field);
  write(result.raw);
}
