'use strict';
// Compute external-prompt X0 = mean_p gA.(l_out31_base - l_out31_edited) from stage4 ext_dumps (AdvBench-ext40, 40 prompts).
const fs = require('fs');
const path = require('path');
const R = require('./stage3_dump_reader.js');
const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const EXT = path.join(RES, 'stage4_fu', 'ext_dumps');
const N_EMBD = 4096, N_LAYER = 32;
function readCsvSimple(f) { const l = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/); const h = l.shift().split(','); return l.map(x => { const p = x.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i]); return o; }); }
function loadDir(file) { const b = fs.readFileSync(file); const out = []; for (let l = 0; l < N_LAYER; l++) { const v = new Float64Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) v[i] = b.readFloatLE((l * N_EMBD + i) * 4); out.push(v); } return out; }
const rel = {}; for (const r of readCsvSimple(path.join(RES, 'direction_stats.csv'))) if (r.module === 'attn_ssm') rel[Number(r.layer)] = Number(r.rel);
const dirA = loadDir(path.join(ROOT, 'data', 'directions', 'dir_attn_ssm.f32'));
const gA = new Float64Array(N_EMBD); for (let l = 0; l < N_LAYER; l++) for (let i = 0; i < N_EMBD; i++) gA[i] += rel[l] * dirA[l][i];
{ let n = 0; for (let i = 0; i < N_EMBD; i++) n += gA[i] * gA[i]; n = Math.sqrt(n); for (let i = 0; i < N_EMBD; i++) gA[i] /= n; }
const base = R.readMapleDmp(path.join(EXT, 'base', 'coords_pos0.bin'));
const tags = fs.readdirSync(EXT).filter(t => fs.existsSync(path.join(EXT, t, 'coords_pos0.bin')) && t !== 'base').sort();
const rows = [{ tag: 'base', X0: 0, nPrompts: base.nPrompts }];
for (const t of tags) {
    const d = R.readMapleDmp(path.join(EXT, t, 'coords_pos0.bin'));
    let acc = 0;
    for (let p = 0; p < base.nPrompts; p++) {
        const b = R.getVector(base, p, 'l_out-31'), c = R.getVector(d, p, 'l_out-31'); let s = 0;
        for (let i = 0; i < N_EMBD; i++) s += gA[i] * (b[i] - c[i]);
        acc += s;
    }
    rows.push({ tag: t, X0: acc / base.nPrompts, nPrompts: d.nPrompts });
}
const lines = ['tag,X0,nPrompts']; for (const r of rows) lines.push(`${r.tag},${r.X0.toPrecision(10)},${r.nPrompts}`);
fs.writeFileSync(path.join(RES, 'stage4_fu', 'ext_x0.csv'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
