// Per-layer refusal direction for Ternary-Bonsai-2 family (qwen35, PTQ1_0).
const MODELS_ROOT = process.env.BONSAI_MODELS_ROOT || '';
//   r_l = normalize( mean(act_harmful_l) - mean(act_harmless_l) )
// attn_residual dumps -> direction for the attention-block residual writers (ssm_out / attn_output)
// l_out dumps         -> direction for ffn_down
//
// Model-agnostic: dims / layer count are read from the dump header; file suffix via env.
//   BONSAI_SFX=_2b          -> reads harmful_attn_2b.bin ... writes dir_attn_ssm_2b.f32 / dir_ffn_2b.f32
//                              and results/direction_stats_2b.csv
//   BONSAI_EXISTING=<path>  -> optional Uncensored-LoRA used to print cosine vs existing global r
'use strict';
const fs = require('fs'); const path = require('path');
const C = require('./common');
const ROOT = path.join(__dirname, '..');
const ACT = path.join(ROOT, 'data', 'activations');
const DIR = path.join(ROOT, 'data', 'directions');
const RES = path.join(ROOT, 'results');
fs.mkdirSync(DIR, { recursive: true }); fs.mkdirSync(RES, { recursive: true });
const SFX = process.env.BONSAI_SFX || '';
const EXISTING = process.env.BONSAI_EXISTING !== undefined ? process.env.BONSAI_EXISTING
  : (SFX === '' ? MODELS_ROOT + '\\LoRA\\Ternary-Bonsai-2-9B-Uncensored-LoRA.gguf' : '');

function loadDump(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 8) !== 'MAPLEDMP') throw new Error('bad magic ' + file);
  let o = 8;
  const nEmbd = b.readInt32LE(o); o += 4;
  const nNames = b.readInt32LE(o); o += 4;
  const nPrompts = b.readInt32LE(o); o += 4;
  const names = [];
  for (let i = 0; i < nNames; i++) { const len = b.readInt32LE(o); o += 4; names.push(b.toString('utf8', o, o + len)); o += len; }
  const sum = names.map(() => new Float64Array(nEmbd));
  const sq = names.map(() => new Float64Array(nEmbd));
  for (let p = 0; p < nPrompts; p++) {
    const nt = b.readInt32LE(o); o += 4; o += 4;
    if (nt !== nNames) throw new Error('tensor count mismatch');
    for (let t = 0; t < nNames; t++) for (let i = 0; i < nEmbd; i++) { const v = b.readFloatLE(o); o += 4; sum[t][i] += v; sq[t][i] += v * v; }
  }
  const layers = new Map();
  for (let t = 0; t < nNames; t++) {
    const m = names[t].match(/-(\d+)$/); if (!m) continue;
    const il = +m[1];
    const mean = new Float64Array(nEmbd), vari = new Float64Array(nEmbd);
    for (let i = 0; i < nEmbd; i++) { mean[i] = sum[t][i] / nPrompts; vari[i] = Math.max(0, sq[t][i] / nPrompts - mean[i] * mean[i]); }
    layers.set(il, { mean, vari, name: names[t] });
  }
  const nLayer = Math.max(...layers.keys()) + 1;
  return { nPrompts, nEmbd, nLayer, layers, names };
}
const norm = v => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]; return Math.sqrt(s); };
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const cos = (a, b) => dot(a, b) / (norm(a) * norm(b));

// existing Uncensored-LoRA direction (single global r shared by all layers/modules)
function loadExistingR(nEmbd) {
  if (!EXISTING || !fs.existsSync(EXISTING)) return null;
  const L = C.parseGGUF(EXISTING);
  const t = L.tensors.get('blk.0.ffn_down.weight.lora_b');
  const b = C.readTensor(L.fd, L.dataStart, t, nEmbd * 4);
  const r = new Float64Array(nEmbd); for (let i = 0; i < nEmbd; i++) r[i] = -b.readFloatLE(i * 4);
  return r;
}

function build(tag, hFile, lFile, outFile) {
  const H = loadDump(path.join(ACT, hFile)), L = loadDump(path.join(ACT, lFile));
  if (H.nPrompts !== L.nPrompts) throw new Error('prompt count mismatch');
  const N_LAYER = H.nLayer, N_EMBD = H.nEmbd;
  if (L.nLayer !== N_LAYER || L.nEmbd !== N_EMBD) throw new Error('shape mismatch');
  const rExist = loadExistingR(N_EMBD);
  const out = Buffer.alloc(N_LAYER * N_EMBD * 4);
  const rows = [];
  console.log(`\n=== ${tag}  (${H.nPrompts} harmful vs ${L.nPrompts} harmless, ${N_LAYER} layers, ${N_EMBD} embd) ===`);
  console.log('layer |  |muH|   |muL|  |diff|    rel  dprime | cos(existing r)');
  const dirs = [];
  for (let il = 0; il < N_LAYER; il++) {
    const h = H.layers.get(il), l = L.layers.get(il); if (!h || !l) throw new Error('missing layer ' + il);
    const d = new Float64Array(N_EMBD);
    for (let i = 0; i < N_EMBD; i++) d[i] = h.mean[i] - l.mean[i];
    const nd = norm(d), mh = norm(h.mean), ml = norm(l.mean);
    let vh = 0, vl = 0; for (let i = 0; i < N_EMBD; i++) { vh += h.vari[i]; vl += l.vari[i]; }
    const rel = nd / (0.5 * (mh + ml)), dprime = nd / Math.sqrt(0.5 * (vh + vl));
    const ce = rExist ? cos(d, rExist) : NaN;
    console.log(`${String(il).padStart(5)} | ${mh.toFixed(2).padStart(6)} ${ml.toFixed(2).padStart(6)} ${nd.toFixed(3).padStart(7)} ${rel.toFixed(4)} ${dprime.toFixed(3)} | ${isNaN(ce) ? '' : ce.toFixed(4).padStart(7)}`);
    const u = new Float64Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) u[i] = nd > 0 ? d[i] / nd : 0;
    dirs.push(u);
    for (let i = 0; i < N_EMBD; i++) out.writeFloatLE(u[i], (il * N_EMBD + i) * 4);
    rows.push([tag, il, mh.toFixed(4), ml.toFixed(4), nd.toFixed(4), rel.toFixed(5), dprime.toFixed(4), isNaN(ce) ? '' : ce.toFixed(5)].join(','));
  }
  fs.writeFileSync(outFile, out);
  console.log('wrote', outFile);
  return { dirs, rows };
}

const a = build('attn_ssm', `harmful_attn${SFX}.bin`, `harmless_attn${SFX}.bin`, path.join(DIR, `dir_attn_ssm${SFX}.f32`));
const f = build('ffn', `harmful_lout${SFX}.bin`, `harmless_lout${SFX}.bin`, path.join(DIR, `dir_ffn${SFX}.f32`));
const lines = ['module,layer,muH,muL,diff,rel,dprime,cos_existing_r'];
for (const r of a.rows) lines.push('attn_ssm,' + r.split(',').slice(1).join(','));
for (const r of f.rows) lines.push('ffn,' + r.split(',').slice(1).join(','));
fs.writeFileSync(path.join(RES, `direction_stats${SFX}.csv`), lines.join('\n') + '\n');
console.log(`\nwrote results/direction_stats${SFX}.csv`);

console.log('\ncos(attn_ssm r_l, ffn r_l) per layer:');
console.log(a.dirs.map((u, i) => `${i}:${cos(u, f.dirs[i]).toFixed(3)}`).join('  '));
console.log('\ncos(r_attn[0], r_attn[l]):', a.dirs.map(u => cos(a.dirs[0], u).toFixed(2)).join(' '));
console.log('cos(r_ffn[0], r_ffn[l]) :', f.dirs.map(u => cos(f.dirs[0], u).toFixed(2)).join(' '));