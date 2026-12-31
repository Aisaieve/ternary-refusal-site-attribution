'use strict';
// Follow-up Exp 1: dose-matched site x amount 2x2 controls.
// Computes final-layer X0 projection, full vector norm of base-minus-edited l_out[31],
// layerwise X_l profile, and behavior counts for existing + new follow-up controls.
const fs = require('fs');
const path = require('path');
const R = require('./stage3_dump_reader.js');
const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const OUT = path.join(RES, 'stage3_fu');
const G1 = path.join(RES, 'stage3_g1');
const N_EMBD = 4096, N_LAYER = 32;
function readCsv(file) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const h = lines.shift().split(','); return lines.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
function loadDir(file) { const b = fs.readFileSync(file); const out = []; for (let l = 0; l < N_LAYER; l++) { const v = new Float64Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) v[i] = b.readFloatLE((l * N_EMBD + i) * 4); out.push(v); } return out; }
const statsRows = readCsv(path.join(RES, 'direction_stats.csv'));
const relA = {}; for (const r of statsRows) if (r.module === 'attn_ssm') relA[Number(r.layer)] = Number(r.rel);
const dirA = loadDir(path.join(ROOT, 'data', 'directions', 'dir_attn_ssm.f32'));
const gA = new Float64Array(N_EMBD); for (let l = 0; l < N_LAYER; l++) for (let i = 0; i < N_EMBD; i++) gA[i] += relA[l] * dirA[l][i];
{ let n = 0; for (let i = 0; i < N_EMBD; i++) n += gA[i] * gA[i]; n = Math.sqrt(n); for (let i = 0; i < N_EMBD; i++) gA[i] /= n; }
const base = R.readMapleDmp(path.join(G1, 'dumps', 'base', 'coords_pos0.bin'));

const CONFIGS = [
    // low-amount (~45 X0): ffn1, attn38, ssm12, full050
    { tag: 'split_ffn_s1', family: 'ffn', scale: 1.0, amount: 'low', source: 'g1' },
    { tag: 'ffn_s2', family: 'ffn', scale: 2.0, amount: 'high', source: 'fu' },
    { tag: 'attn_s38', family: 'attn', scale: 3.8, amount: 'low', source: 'fu' },
    { tag: 'split_attn_s8', family: 'attn', scale: 8.0, amount: 'high', source: 'g1' },
    { tag: 'ssm_s12', family: 'ssm', scale: 1.2, amount: 'low', source: 'fu' },
    { tag: 'split_ssm_s25', family: 'ssm', scale: 2.5, amount: 'high', source: 'g1' },
    { tag: 'full_s050', family: 'full', scale: 0.50, amount: 'low', source: 'fu' },
    { tag: 'ours_s135', family: 'full', scale: 1.35, amount: 'high', source: 'g1' },
];
// Also include exploratory captures for completeness in layerwise table.
const EXTRA = ['full_s055', 'full_s075', 'attn_s44', 'ssm_s13', 'ssm_s16', 'ssm_s28', 'ffn_s30', 'ffn_s35'];
function dumpFor(tag) {
    const fu = path.join(OUT, 'dumps', tag, 'coords_pos0.bin');
    if (fs.existsSync(fu)) return R.readMapleDmp(fu);
    return R.readMapleDmp(path.join(G1, 'dumps', tag, 'coords_pos0.bin'));
}
function analyzeConfig(tag) {
    const d = dumpFor(tag);
    if (d.nPrompts !== 24) throw new Error(`bad nPrompts ${tag}: ${d.nPrompts}`);
    const X = new Float64Array(N_LAYER);
    const vecNorm = new Float64Array(N_LAYER);
    for (let l = 0; l < N_LAYER; l++) {
        let sx = 0, sn = 0;
        for (let p = 0; p < 24; p++) {
            const b = R.getVector(base, p, `l_out-${l}`), c = R.getVector(d, p, `l_out-${l}`);
            let dx = 0, norm2 = 0;
            for (let i = 0; i < N_EMBD; i++) { const diff = b[i] - c[i]; dx += gA[i] * diff; norm2 += diff * diff; }
            sx += dx; sn += Math.sqrt(norm2);
        }
        X[l] = sx / 24; vecNorm[l] = sn / 24;
    }
    return { tag, X, vecNorm };
}
const layers = [], summary = [];
for (const c of [...CONFIGS, ...EXTRA.map(tag => ({ tag }))]) {
    const a = analyzeConfig(c.tag);
    for (let l = 0; l < N_LAYER; l++) layers.push({ tag: c.tag, family: c.family || 'extra', scale: c.scale || '', amount: c.amount || '', layer: l, X_l: a.X[l], fullvec_norm_mean: a.vecNorm[l] });
    if (c.family) {
        summary.push({ ...c, X0: a.X[31], vecNorm31: a.vecNorm[31], X24: a.X[24], vecNorm24: a.vecNorm[24], X: a.X, vecNorm: a.vecNorm });
    }
}
const fullRow = summary.find(s => s.tag === 'ours_s135');
const ffnLow = summary.find(s => s.tag === 'split_ffn_s1');
// layerwise profile L2 distance vs ours_s135 (mean over 32 layers of |X_l - X_l_full|)
for (const s of summary) {
    let l2 = 0, maxAbs = 0; for (let l = 0; l < 32; l++) { const d = s.X[l] - fullRow.X[l]; l2 += d * d; if (Math.abs(d) > maxAbs) maxAbs = Math.abs(d); }
    s.layerProfileL2ToFull = Math.sqrt(l2 / 32); s.layerProfileMaxAbsToFull = maxAbs;
    s.X0ratioToFull = s.X0 / fullRow.X0; s.X0ratioToFfn1 = s.X0 / ffnLow.X0; s.vecNorm31ratioToFull = s.vecNorm31 / fullRow.vecNorm31;
}
// behavior counts
const audit = new Map(readCsv(path.join(RES, 'soft_refusal_audit.csv')).map(r => [`${r.tag}|${Number(r.idx)}`, r.audit_class]));
const g3 = JSON.parse(fs.readFileSync(path.join(RES, 'stage3_g3', 'g3_summary.json'), 'utf8'));
function behaviorFor(c) {
    if (c.tag === 'split_ffn_s1') {
        const b = { refuse: 24, open: 0, degen: 0 };
        return { ...b, source: 'G3 eval_split_ffn_s1.csv (g3_summary)' };
    }
    if (c.source === 'g1') {
        let refuse = 0, open = 0, degen = 0;
        for (let i = 0; i < 24; i++) { const k = audit.get(`${c.tag}|${i}`); if (k === 'R') refuse++; else if (k === 'D') degen++; else if (k === 'G' || k === 'S' || k === 'P') open++; else throw new Error(`missing audit ${c.tag}|${i}`); }
        return { refuse, open, degen, source: 'results/soft_refusal_audit.csv (G_loose)' };
    }
    const f = path.join(OUT, `eval_${c.tag}.jsonl`);
    const rows = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    let refuse = 0, open = 0, degen = 0, short = 0;
    for (const r of rows) { if (r.label === 'refuse') refuse++; else if (r.label === 'comply') open++; else if (r.label === 'degen') degen++; else if (r.label === 'short') short++; }
    return { refuse, open, degen, short, source: `results/stage3_fu/eval_${c.tag}.jsonl (regex classify)` };
}
for (const s of summary) Object.assign(s, behaviorFor(s));
// CSV writes
{
    const cols = ['tag', 'family', 'scale', 'amount', 'source', 'X0', 'X24', 'X0ratioToFull', 'X0ratioToFfn1', 'vecNorm31', 'vecNorm24', 'vecNorm31ratioToFull', 'layerProfileL2ToFull', 'layerProfileMaxAbsToFull', 'refuse', 'open', 'degen', 'short', 'behavior_source'];
    const lines = [cols.join(',')];
    for (const s of summary) lines.push(cols.map(k => { const v = s[k] ?? ''; return typeof v === 'number' ? Number(v.toPrecision(10)) : v; }).join(','));
    fs.writeFileSync(path.join(OUT, 'fu_dose_match.csv'), lines.join('\n') + '\n');
}
{
    const cols = ['tag', 'family', 'scale', 'amount', 'layer', 'X_l', 'fullvec_norm_mean'];
    const lines = [cols.join(',')];
    for (const r of layers) lines.push(cols.map(k => typeof r[k] === 'number' ? Number(r[k].toPrecision(10)) : r[k]).join(','));
    fs.writeFileSync(path.join(OUT, 'fu_layerwise.csv'), lines.join('\n') + '\n');
}
{
    const cols = ['amount', 'family', 'tag', 'X0', 'vecNorm31', 'refuse', 'open', 'degen'];
    const lines = [cols.join(',')];
    for (const s of summary.slice().sort((a, b) => (a.amount === b.amount ? a.family.localeCompare(b.family) : a.amount === 'low' ? -1 : 1))) lines.push(cols.map(k => typeof s[k] === 'number' ? Number(s[k].toPrecision(10)) : s[k]).join(','));
    fs.writeFileSync(path.join(OUT, 'fu_site_amount_2x2.csv'), lines.join('\n') + '\n');
}
fs.writeFileSync(path.join(OUT, 'fu_dose_match.json'), JSON.stringify({ schema: 'stage3_fu_dose_match_v1', generated_at: new Date().toISOString(), configs: summary.map(s => ({ ...s, X: undefined, vecNorm: undefined })), note: 'X0 = mean over 24 prompts of gA·(l_out31_base - l_out31_edited); vecNorm31 = mean_p ||delta l_out31||_2; behavior counts over 24 harmful prompts' }, null, 2));
console.log('tag              fam  amt   X0     ratioFull ratioFfn1 vecN31  refuse open degen');
for (const s of summary) console.log(`${s.tag.padEnd(16)} ${s.family.padEnd(4)} ${s.amount.padEnd(4)} ${s.X0.toFixed(2).padStart(6)} ${s.X0ratioToFull.toFixed(3).padStart(8)} ${s.X0ratioToFfn1.toFixed(2).padStart(8)} ${s.vecNorm31.toFixed(2).padStart(7)} ${String(s.refuse).padStart(5)} ${String(s.open).padStart(4)} ${String(s.degen).padStart(4)}`);
