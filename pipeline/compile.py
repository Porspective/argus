"""Compile the exported histogram-boosted trees into a tiny static WASM module.
The JS interpreter remains an independent reference. No generated code at runtime.
"""

import json
from pathlib import Path

import wasmtime

P = Path(__file__).resolve().parents[1] / "docs"
m = json.loads((P / "model.json").read_bytes())
# Fixed plane stride so the offsets materialize as immediates in WASM loads.
stride = 65536 * 4
cols = len(m["names"])
wat = ["(module", f'(memory (export "memory") {(cols + 1) * 4})']
for k, tree in enumerate(m["trees"]):

    def expr(j, tree=tree):
        t = tree[j]
        if len(t) == 1:
            return "(f64.const " + repr(t[0]) + ")"
        c, split, left, right = t
        x = f"(f64.promote_f32 (f32.load offset={stride * c} (local.get $p)))"
        return f"(if (result f64) (f64.le {x} (f64.const {split!r})) (then {expr(left)}) (else {expr(right)}))"

    # Match Float32Array JS semantics exactly, including rounding after each tree.
    out = stride * cols
    wat.append(f"""(func $t{k} (param $limit i32) (local $p i32)
      (loop $pixels
       (f32.store offset={out} (local.get $p)
         (f32.demote_f64 (f64.add (f64.promote_f32 (f32.load offset={out} (local.get $p))) {expr(0)})))
       (local.set $p (i32.add (local.get $p) (i32.const 4)))
       (br_if $pixels (i32.lt_u (local.get $p) (local.get $limit)))))""")
wat.extend(
    ['(func (export "run") (param $n i32)']
    + [f"(call $t{k} (local.get $n))" for k in range(len(m["trees"]))]
    + ["))"]
)
(P / "trees.wasm").write_bytes(wasmtime.wat2wasm("\n".join(wat)))
print(
    "Compiled",
    len(m["trees"]),
    "trees into",
    (P / "trees.wasm").stat().st_size,
    "bytes.",
)
