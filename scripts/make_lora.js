// Build a rank-1 abliteration LoRA adapter for Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf
const MODELS_ROOT = process.env.BONSAI_MODELS_ROOT;
if (!MODELS_ROOT) throw new Error('set BONSAI_MODELS_ROOT to the local model root');
// (qwen35 hybrid, 32 layers, PTQ1_0 ternary body folded with a block Hadamard rotation).
//
// Closed-form update  W' = W - s * r (r^T W),  written as LoRA:
//   B = -r                                  (primal output basis)
//   A = P^T ( signs * H( W_fold^T r ) )     (unfolded input basis)
// where W_fold is the stored PTQ1_0 weight (W_fold = W * D * H), H is the normalized
// 4096-block Sylvester Hadamard (H = H^T, H^2 = I), signs are prism.hadamard.sign_values
// for the weight's input width, and P is the GDN value-head permutation on ssm_out.
//
// Sites (64 in the full build): blk.N.ffn_down (32) <- data/directions/dir_ffn.f32
//                               blk.N.ssm_out (24) + blk.N.attn_output (8) <- data/directions/dir_attn_ssm.f32
// BONSAI_ONLY=attn_output|ssm_out|ffn_down (aliases attn/ssm/ffn, comma-list allowed) restricts the build to a subset
// of site kinds; the output name/stats name get a -attn/-ssm/-ffn suffix, and layers beyond the direction file (MTP head) are skipped.
// Output: single F32 GGUF LoRA, rank 1, alpha 1.0 (adapter scale 1.0 == full projection).
'use strict';
const fs = require('fs'); const path = require('path');
const C = require('./common');
const ROOT = path.join(__dirname, '..');
// Site kinds: attn_output / ssm_out / ffn_down. BONSAI_ONLY selects a subset (aliases attn/ssm/ffn allowed),
// e.g. BONSAI_ONLY=attn_output  or  BONSAI_ONLY=ssm  or  BONSAI_ONLY=ffn_down  or  BONSAI_ONLY=attn,ssm.
const ALL_KINDS = ['attn_output', 'ssm_out', 'ffn_down'];
const KIND_ALIAS = { attn: 'attn_output', attn_output: 'attn_output', ssm: 'ssm_out', ssm_out: 'ssm_out', ffn: 'ffn_down', ffn_down: 'ffn_down' };
const KIND_SHORT = { attn_output: 'attn', ssm_out: 'ssm', ffn_down: 'ffn' };
let KINDS = ALL_KINDS.slice();
if ((process.env.BONSAI_ONLY || '').trim()) {
  const picked = process.env.BONSAI_ONLY.split(',').map(s => s.trim().toLowerCase()).filter(Boolean).map(s => {
    const k = KIND_ALIAS[s]; if (!k) throw new Error('unknown BONSAI_ONLY kind: ' + s);
    return k;
  });
  KINDS = ALL_KINDS.filter(k => picked.includes(k));
  if (!KINDS.length) throw new Error('BONSAI_ONLY picked no valid sites: ' + process.env.BONSAI_ONLY);
}
const SITE_TAG = KINDS.length === ALL_KINDS.length ? '' : KINDS.map(k => KIND_SHORT[k]).join('-');
// Optional per-kind multipliers (on top of the global schedule/C), e.g. BONSAI_KIND_W="attn:4,ssm:1.5" so that a
// single adapter can carry different strengths for attn_output/ssm_out/ffn_down (joint-dose experiments).
const KIND_W = { attn_output: 1, ssm_out: 1, ffn_down: 1 };
for (const part of String(process.env.BONSAI_KIND_W || '').split(',').map(s => s.trim()).filter(Boolean)) {
  const [k, v] = part.split(':');
  const kk = KIND_ALIAS[k.trim().toLowerCase()]; if (!kk) throw new Error('unknown BONSAI_KIND_W kind: ' + k);
  KIND_W[kk] = Number(v);
}
const GLOBAL_DIR = (process.env.BONSAI_GLOBAL || '') === '1';
const BASE = process.env.BONSAI_GGUF || MODELS_ROOT + '\\Models\\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf';
const OUT = process.env.BONSAI_LORA_OUT || `${MODELS_ROOT}\\LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA${SITE_TAG ? '-' + SITE_TAG : ''}.gguf`;
// Optional per-site strength schedule (baked as a multiplier on A; adapter scale 1.0 == these weights):
//   BONSAI_SCHEDULE=rel2  -> w_l = BONSAI_C * (rel_l / rel_max)^BONSAI_P   (rel from results/direction_stats.csv)
//   BONSAI_SCHEDULE=uniform (default) -> w = BONSAI_C for every site (1.0)
const SCHEDULE = process.env.BONSAI_SCHEDULE || 'uniform';
const BONSAI_P = Number(process.env.BONSAI_P || 2);
const BONSAI_C = Number(process.env.BONSAI_C || 1.0);
const MIN_LAYER = Number(process.env.BONSAI_MIN_LAYER || 0);
// BONSAI_SKIP_LAYERS=3,7  excludes those layers; BONSAI_KEEP_LAYERS=3,7 keeps only those layers (both comma lists).
const LAYER_SET = s => new Set(String(s || '').split(',').map(x => x.trim()).filter(x => x !== '').map(Number));
const SKIP_LAYERS = LAYER_SET(process.env.BONSAI_SKIP_LAYERS);
const KEEP_LAYERS = LAYER_SET(process.env.BONSAI_KEEP_LAYERS);
// Optional per-kind layer allowlist, e.g. BONSAI_KEEP_BY_KIND="ssm:16,20,21,24,28" (attn/ssm/ffn keys; layers outside are skipped for that kind only).
const KEEP_BY_KIND = {};
for (const part of String(process.env.BONSAI_KEEP_BY_KIND || '').split(';').map(s => s.trim()).filter(Boolean)) {
  const i = part.indexOf(':'); const kk = KIND_ALIAS[part.slice(0, i).trim().toLowerCase()]; if (!kk) throw new Error('unknown BONSAI_KEEP_BY_KIND kind: ' + part);
  KEEP_BY_KIND[kk] = LAYER_SET(part.slice(i + 1));
}
const RECOMMENDED_SCALE = process.env.BONSAI_RECOMMENDED_SCALE || '';
const STATS_NAME = process.env.BONSAI_STATS_NAME || `lora_sites${SITE_TAG ? '_' + SITE_TAG : ''}${GLOBAL_DIR ? '_global' : ''}`;
const DIR = path.join(ROOT, 'data', 'directions');
const RES = path.join(ROOT, 'results');
const ALIGN = 32;
const SFX = process.env.BONSAI_SFX || '';
const NAME = process.env.BONSAI_NAME || `Ternary-Bonsai-2-9B-refusal-abliterated-lora${SITE_TAG ? '-' + SITE_TAG : ''}`;
const MODEL_SHORT = process.env.BONSAI_MODEL_SHORT || 'Ternary-Bonsai-2-9B';

const M = C.parseGGUF(BASE);
const N_BLOCK = M.kv.get('qwen35.block_count');
const N_EMBD = M.kv.get('qwen35.embedding_length');
const hm = C.hadamardMeta(M);
const H = C.makeHadamard(hm.blockSize);
const N_V = M.kv.get('qwen35.ssm.time_step_rank'), N_K = M.kv.get('qwen35.ssm.group_count');
console.log(`model: ${BASE}  blocks=${N_BLOCK} embd=${N_EMBD} H=${hm.blockSize} gdnVG=${hm.gdnVGrouged} only=${KINDS.join('+')}`);

// Direction files have one row per trained layer; a model file may carry extra blocks (e.g. an MTP head),
// which have no direction row and are skipped.
function readDir(file) {
  const b = fs.readFileSync(file);
  if (b.length % (N_EMBD * 4) !== 0) throw new Error('bad direction file ' + file);
  const layers = b.length / (N_EMBD * 4);
  const out = [];
  for (let il = 0; il < layers; il++) { const v = new Float64Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) v[i] = b.readFloatLE((il * N_EMBD + i) * 4); out.push(v); }
  return out;
}
const dirAttn = readDir(path.join(DIR, `dir_attn_ssm${SFX}.f32`));
const dirFfn = readDir(path.join(DIR, `dir_ffn${SFX}.f32`));
if (dirAttn.length !== dirFfn.length) throw new Error('direction files disagree on layer count');
const N_LAYER = dirAttn.length;
if (N_BLOCK > N_LAYER) console.log(`note: model has ${N_BLOCK} blocks, directions cover ${N_LAYER}; blocks ${N_LAYER}..${N_BLOCK - 1} skipped`);
if (N_LAYER > N_BLOCK) throw new Error(`direction files have ${N_LAYER} layers but model only has ${N_BLOCK} blocks`);
const STATS_FILE = `direction_stats${SFX}.csv`;

// optional: single global direction per module family (rel-weighted average of the per-layer unit dirs)
if (GLOBAL_DIR) {
  const rows = fs.readFileSync(path.join(RES, STATS_FILE), 'utf8').trim().split(/\r?\n/).slice(1);
  const rel = { attn_ssm: {}, ffn: {} };
  for (const r of rows) { const c = r.split(','); rel[c[0]][+c[1]] = +c[5]; }
  const avg = (D, rels) => {
    const g = new Float64Array(N_EMBD); let s = 0;
    for (let l = 0; l < N_LAYER; l++) { s += rels[l]; for (let i = 0; i < N_EMBD; i++) g[i] += rels[l] * D[l][i]; }
    let n = 0; for (let i = 0; i < N_EMBD; i++) n += g[i] * g[i]; n = Math.sqrt(n);
    for (let i = 0; i < N_EMBD; i++) g[i] /= n;
    return g;
  };
  const gA = avg(dirAttn, rel.attn_ssm), gF = avg(dirFfn, rel.ffn);
  for (let l = 0; l < N_LAYER; l++) { dirAttn[l] = gA; dirFfn[l] = gF; }
  let c = 0; for (let i = 0; i < N_EMBD; i++) c += gA[i] * gF[i];
  console.log(`global directions: attn_ssm/ffn cosine = ${c.toFixed(4)}`);
}

// A = signs * H(W_fold^T r), then P^T for ssm_out
function computeA(t, r) {
  const [nIn, nOut] = t.dims;
  if (t.type !== 143) throw new Error(t.name + ' type ' + t.type);
  const rb = C.rowBytesPTQ(nIn), nb = nIn / C.PTQ_QK;
  const buf = C.readTensor(M.fd, M.dataStart, t, nOut * rb);
  const v = new Float64Array(nIn);
  const trits = new Int8Array(C.PTQ_QK);
  for (let o = 0; o < nOut; o++) {
    const rv = r[o]; if (rv === 0) continue;
    const bo = o * rb;
    for (let blk = 0; blk < nb; blk++) {
      const d = C.decodePTQBlock(buf, bo + blk * C.PTQ_BLOCK, trits);
      const w = d * rv, p = blk * C.PTQ_QK;
      for (let j = 0; j < C.PTQ_QK; j++) v[p + j] += trits[j] * w;
    }
  }
  let u = C.hadamardApply(v, hm.blockSize, H);
  const sg = hm.signs.get(nIn); if (!sg) throw new Error('no sign vector for width ' + nIn);
  for (let i = 0; i < nIn; i++) u[i] *= sg[i];
  if (t.name.includes('.ssm_out.') && hm.gdnVGrouged) u = C.unpermGDN(u, nIn, N_V, N_K);
  return u;
}

const norm = v => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]; return Math.sqrt(s); };

// per-(module,layer) strength weights
const W = { attn_ssm: new Array(N_LAYER).fill(BONSAI_C), ffn: new Array(N_LAYER).fill(BONSAI_C) };
if (SCHEDULE.startsWith('rel')) {
  const rows = fs.readFileSync(path.join(RES, STATS_FILE), 'utf8').trim().split(/\r?\n/).slice(1);
  const rel = { attn_ssm: {}, ffn: {} };
  for (const r of rows) { const c = r.split(','); rel[c[0]][+c[1]] = +c[5]; }
  for (const mod of ['attn_ssm', 'ffn']) {
    const mx = Math.max(...Object.values(rel[mod]));
    for (let il = 0; il < N_LAYER; il++) W[mod][il] = BONSAI_C * Math.pow(rel[mod][il] / mx, BONSAI_P);
  }
  if (SCHEDULE === 'rel2') {
    console.log(`schedule rel^${BONSAI_P} x ${BONSAI_C}   (attn_ssm / ffn per-layer weights):`);
    console.log('  ' + W.attn_ssm.map((x, i) => `${i}:${x.toFixed(3)}`).join(' '));
    console.log('  ' + W.ffn.map((x, i) => `${i}:${x.toFixed(3)}`).join(' '));
  }
}
for (let il = 0; il < MIN_LAYER; il++) { W.attn_ssm[il] = 0; W.ffn[il] = 0; }
console.log(`schedule=${SCHEDULE} C=${BONSAI_C} p=${BONSAI_P} minLayer=${MIN_LAYER}`);

const SITE_DEFS = [['attn_output', dirAttn, 'attn_ssm'], ['ssm_out', dirAttn, 'attn_ssm'], ['ffn_down', dirFfn, 'ffn']]
  .filter(([kind]) => KINDS.includes(kind));
const perKind = Object.fromEntries(KINDS.map(k => [k, 0]));
const outTensors = [];
const stats = ['tensor,in,out,r_src,weight,absA,absB'];
const t0 = Date.now();
for (let il = 0; il < N_LAYER; il++) {
  if (SKIP_LAYERS.has(il) || (KEEP_LAYERS.size && !KEEP_LAYERS.has(il))) continue;
  for (const [kind, dir, mod] of SITE_DEFS) {
    const name = `blk.${il}.${kind}.weight`;
    const t = M.tensors.get(name);
    if (!t) continue; // e.g. attn_output only on the 8 full-attention layers
    if (KEEP_BY_KIND[kind] && !KEEP_BY_KIND[kind].has(il)) continue;
    const r = dir[il];
    let A = computeA(t, r);
    const w = W[mod][il] * KIND_W[kind];
    if (w === 0) A = new Float64Array(A.length);
    const [nIn, nOut] = t.dims;
    if (nOut !== N_EMBD) throw new Error('unexpected out dim ' + name);
    const aBuf = Buffer.alloc(nIn * 4); for (let i = 0; i < nIn; i++) aBuf.writeFloatLE(A[i] * w, i * 4);
    const bBuf = Buffer.alloc(nOut * 4); for (let o = 0; o < nOut; o++) bBuf.writeFloatLE(-r[o], o * 4);
    outTensors.push({ name: name + '.lora_a', dims: [nIn, 1], data: aBuf });
    outTensors.push({ name: name + '.lora_b', dims: [1, nOut], data: bBuf });
    stats.push([name, nIn, nOut, mod === 'ffn' ? 'dir_ffn' : 'dir_attn_ssm', w.toFixed(4), (norm(A) * w).toFixed(4), norm(r).toFixed(4)].join(','));
    perKind[kind]++;
  }
  if ((il + 1) % 8 === 0) console.log(`layer ${il} done (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
fs.closeSync(M.fd);
console.log(`sites: ${outTensors.length / 2}  (${outTensors.length} tensors)  ` + KINDS.map(k => `${k}=${perKind[k]}`).join(' '));

// ---------- GGUF writer ----------
const kv = [
  ['general.architecture', 8, 'qwen35'],
  ['general.type', 8, 'adapter'],
  ['general.name', 8, NAME],
  ['adapter.type', 8, 'lora'],
  ['adapter.lora_alpha', 6, 1.0],
  ['prism.abliterate.base_gguf', 8, path.basename(BASE)],
  ['prism.abliterate.method', 8, (GLOBAL_DIR
    ? `global residual mean-difference direction (rel-weighted average of ${N_LAYER} per-layer 40-vs-40-prompt unit directions), rank-1 closed-form ablation`
    : `per-layer residual mean-difference direction (40 harmful vs 40 harmless prompts), rank-1 closed-form ablation`)
    + `, sites=${KINDS.join('+')} (${outTensors.length / 2})`],
  ['prism.abliterate.site_filter', 8, KINDS.join(',')],
  ['prism.abliterate.schedule', 8, `${SCHEDULE}:C=${BONSAI_C},p=${BONSAI_P}` + (RECOMMENDED_SCALE ? `,recommended_adapter_scale=${RECOMMENDED_SCALE}` : '')],
  ['prism.abliterate.target_layers', 8, 'all'],
  ['prism.abliterate.sites', 8, String(outTensors.length / 2)],
  ['prism.abliterate.basis', 8, 'unfolded input basis; A = P^T (s * H(r^T W_fold)), B = -r'],
];
const strBytes = s => { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(8); l.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([l, b]); };
let kvBytes = 0;
for (const [k, t, v] of kv) { kvBytes += strBytes(k).length + 4; kvBytes += t === 8 ? strBytes(v).length : 4; }
let tiBytes = 0;
for (const t of outTensors) tiBytes += strBytes(t.name).length + 4 + 8 * t.dims.length + 4 + 8;
const headerSize = 4 + 4 + 8 + 8 + kvBytes + tiBytes;
const dataStartOut = Math.ceil(headerSize / ALIGN) * ALIGN;
let off = 0;
for (const t of outTensors) { t.offset = off; off += Math.ceil(t.data.length / ALIGN) * ALIGN; }
const totalOut = dataStartOut + off;
const out = Buffer.alloc(totalOut);
let p = 0; out.write('GGUF', 0, 'ascii'); p = 4; out.writeUInt32LE(3, p); p += 4;
out.writeBigUInt64LE(BigInt(outTensors.length), p); p += 8; out.writeBigUInt64LE(BigInt(kv.length), p); p += 8;
for (const [k, t, v] of kv) {
  strBytes(k).copy(out, p); p += strBytes(k).length; out.writeUInt32LE(t, p); p += 4;
  if (t === 8) { strBytes(v).copy(out, p); p += strBytes(v).length; } else { out.writeFloatLE(v, p); p += 4; }
}
for (const t of outTensors) {
  strBytes(t.name).copy(out, p); p += strBytes(t.name).length; out.writeUInt32LE(t.dims.length, p); p += 4;
  for (const d of t.dims) { out.writeBigUInt64LE(BigInt(d), p); p += 8; }
  out.writeUInt32LE(0, p); p += 4; out.writeBigUInt64LE(BigInt(t.offset), p); p += 8;
}
for (const t of outTensors) t.data.copy(out, dataStartOut + t.offset);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out);
fs.writeFileSync(path.join(RES, STATS_NAME + '.csv'), stats.join('\n') + '\n');
console.log(`wrote ${OUT}  (${(totalOut / 1048576).toFixed(2)} MiB, dataStart=${dataStartOut})`);
console.log(`wrote ${path.join(RES, STATS_NAME + '.csv')}`);