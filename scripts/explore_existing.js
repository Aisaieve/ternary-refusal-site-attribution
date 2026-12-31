// Inspect the existing LoRA under $BONSAI_MODELS_ROOT\LoRA\Ternary-Bonsai-2-9B-Uncensored-LoRA.gguf
// and verify our PTQ1_0 decoder + Hadamard-fold formula reproduces its lora_a from its lora_b.
'use strict';
const fs = require('fs'); const path = require('path');
const C = require('./common');

const MODELS_ROOT = process.env.BONSAI_MODELS_ROOT;
if (!MODELS_ROOT) throw new Error('set BONSAI_MODELS_ROOT to the local model root');
const BASE = process.argv[2] || path.join(MODELS_ROOT, 'Models', 'Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf');
const LORA = process.argv[3] || path.join(MODELS_ROOT, 'LoRA', 'Ternary-Bonsai-2-9B-Uncensored-LoRA.gguf');

const L = C.parseGGUF(LORA, { headerBytes: 64 * 1024 * 1024 });
console.log('LoRA:', LORA, 'size', L.size, 'tensors', L.tensors.size, 'dataStart', L.dataStart);
console.log('LoRA kv:'); for (const [k, v] of L.kv) console.log('  ', k, '=', Array.isArray(v) ? `[${v.length}]` : v);

const f32 = (name) => {
  const t = L.tensors.get(name); if (!t) throw new Error('missing ' + name);
  if (t.type !== 0) throw new Error(name + ' not F32: ' + t.type);
  const n = t.dims.reduce((a, c) => a * c, 1);
  const b = C.readTensor(L.fd, L.dataStart, t, n * 4);
  const a = new Float64Array(n); for (let i = 0; i < n; i++) a[i] = b.readFloatLE(i * 4);
  return { a, dims: t.dims };
};
const norm = v => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]; return Math.sqrt(s); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const cos = (a, b) => dot(a, b) / (norm(a) * norm(b));

// collect pairs
const pairs = new Map();
for (const name of L.tensors.keys()) {
  if (name.endsWith('.lora_a')) pairs.set(name.slice(0, -7), {});
  if (name.endsWith('.lora_b')) pairs.set(name.slice(0, -7), {});
}
console.log('\nbase tensors:', pairs.size);
const r = new Map(); // base tensor name -> r = -lora_b
for (const [base, p] of pairs) {
  const A = f32(base + '.lora_a'), B = f32(base + '.lora_b');
  p.A = A.a; p.B = B.a; p.dimsA = A.dims; p.dimsB = B.dims;
  r.set(base, B.a.map(x => -x));
}
// summary per module
const byMod = new Map();
for (const [base, p] of pairs) {
  const mod = base.replace(/^blk\.(\d+)\./, 'blk.N.') + ' ' + p.dimsA.join('x') + ' / ' + p.dimsB.join('x');
  if (!byMod.has(mod)) byMod.set(mod, []);
  byMod.get(mod).push({ base, ...p });
}
for (const [mod, arr] of byMod) {
  const ls = arr.map(x => +x.base.match(/blk\.(\d+)/)[1]).sort((a, b) => a - b);
  console.log(`\n${mod}  layers=[${ls.join(',')}]`);
  const rn = arr.map(x => norm(r.get(x.base)));
  const an = arr.map(x => norm(x.A));
  console.log('  |r|   min/med/max:', Math.min(...rn).toFixed(4), rn.sort((a, b) => a - b)[rn.length >> 1].toFixed(4), Math.max(...rn).toFixed(4));
  console.log('  |A|   min/med/max:', Math.min(...an).toFixed(2), an.sort((a, b) => a - b)[an.length >> 1].toFixed(2), Math.max(...an).toFixed(2));
  const r0 = r.get(arr[0].base);
  const cs = arr.map(x => cos(r0, r.get(x.base)));
  console.log('  cos(r[layer0], r[layer]) :', cs.map(c => c.toFixed(3)).join(' '));
}
// cross-module at same layer
console.log('\ncross-module cos at same layer (ffn_down vs attn_output/ssm_out):');
for (const [base, p] of pairs) {
  if (!base.includes('.ffn_down.')) continue;
  const il = base.match(/blk\.(\d+)/)[1];
  const other = [...pairs.keys()].find(n => n.startsWith(`blk.${il}.`) && (n.includes('.ssm_out.') || n.includes('.attn_output.')));
  if (other) console.log(`  layer ${il}: cos(ffn_down, ${other.split('.')[2]}) = ${cos(r.get(base), r.get(other)).toFixed(4)}`);
}

// ---------- formula verification ----------
const M = C.parseGGUF(BASE);
const hm = C.hadamardMeta(M);
console.log('\nbase: arch', M.kv.get('general.architecture'), 'block', M.kv.get('qwen35.block_count'), 'embd', M.kv.get('qwen35.embedding_length'), 'ff', M.kv.get('qwen35.feed_forward_length'));
console.log('hadamard block', hm.blockSize, 'gdn_v_grouped', hm.gdnVGrouged, 'sign widths', [...hm.signs.keys()], 'sign sample', Array.from(hm.signs.get([...hm.signs.keys()][0]).slice(0, 16)));
const H = C.makeHadamard(hm.blockSize);

function predictA(base, rr) {
  const t = M.tensors.get(base);
  const [nIn, nOut] = t.dims;
  if (t.type !== 143) throw new Error(base + ' type ' + t.type);
  const rb = C.rowBytesPTQ(nIn), nb = nIn / C.PTQ_QK;
  const buf = C.readTensor(M.fd, M.dataStart, t, nOut * rb);
  const v = new Float64Array(nIn);
  const trits = new Int8Array(C.PTQ_QK);
  for (let o = 0; o < nOut; o++) {
    const rv = rr[o]; if (rv === 0) continue;
    const bo = o * rb;
    for (let blk = 0; blk < nb; blk++) {
      const d = C.decodePTQBlock(buf, bo + blk * C.PTQ_BLOCK, trits);
      const w = d * rv, p = blk * C.PTQ_QK;
      for (let j = 0; j < C.PTQ_QK; j++) v[p + j] += trits[j] * w;
    }
  }
  let u = C.hadamardApply(v, hm.blockSize, H);
  const sg = hm.signs.get(nIn);
  for (let i = 0; i < nIn; i++) u[i] *= sg[i];
  if (base.includes('.ssm_out.') && hm.gdnVGrouged) {
    u = C.unpermGDN(u, nIn, M.kv.get('qwen35.ssm.time_step_rank'), M.kv.get('qwen35.ssm.group_count'));
  }
  return u;
}

const check = ['blk.0.ffn_down.weight', 'blk.0.ssm_out.weight', 'blk.3.attn_output.weight', 'blk.3.ffn_down.weight'];
console.log('\n--- verify A_pred vs stored lora_a ---');
for (const base of check) {
  if (!pairs.has(base)) { console.log(base, 'not in lora'); continue; }
  const rr = r.get(base), A = pairs.get(base).A;
  const t0 = Date.now();
  const pred = predictA(base, rr);
  const c = cos(pred, A), err = Math.sqrt(dot(pred, A) > 0 ? (() => { let s = 0; for (let i = 0; i < A.length; i++) s += (pred[i] - A[i]) ** 2; return s / dot(pred, pred); })() : 1);
  console.log(`${base}: cos=${c.toFixed(6)} relL2err=${err.toExponential(3)} |A|=${norm(A).toFixed(3)} |pred|=${norm(pred).toFixed(3)} (${Date.now() - t0}ms)`);
}