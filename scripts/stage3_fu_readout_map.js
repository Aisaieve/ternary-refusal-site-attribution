'use strict';
// Follow-up Exp 2: fresh-write vs cumulative-residual readout map.
// For each layer x readout surface computes:
//   - gA projection of edited-minus-base feature (mean over 24 harmful prompts)
//   - cross-config diagonal-LDA probe readability (train11 fit, valid4 evaluation; also train in-sample)
// Surfaces:
//   mixer_fresh = attn_residual[l] - h_in[l] (attn on full-attn layers, ssm otherwise)
//   ffn_fresh   = l_out[l] - attn_residual[l]
//   cumulative  = l_out[l]
// Probe tasks: R vs open {G,S,P} (D excluded), and G vs S.
const fs = require('fs');
const path = require('path');
const R = require('./stage3_dump_reader.js');
const S = require('./stage3_stats.js');
const { TRAIN_TAGS, VALID_TAGS, AUDITED_TAGS } = require('./stage3_configs.js');
const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const G1 = path.join(RES, 'stage3_g1');
const OUT = path.join(RES, 'stage3_fu');
const N_EMBD = 4096, N_LAYER = 32, N_PROMPT = 24;
fs.mkdirSync(OUT, { recursive: true });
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
const FULL_ATTN = new Set([3, 7, 11, 15, 19, 23, 27, 31]);
const audit = new Map(readCsv(path.join(RES, 'soft_refusal_audit.csv')).map(r => [`${r.tag}|${Number(r.idx)}`, r.audit_class]));
const roleByTag = Object.fromEntries([...TRAIN_TAGS.map(t => [t, 'train']), ...VALID_TAGS.map(t => [t, 'valid'])]);
const tags = AUDITED_TAGS;
console.log('loading dumps...');
const dump = {}; for (const t of [...tags, 'base', 'split_ffn_s1']) dump[t] = R.readMapleDmp(path.join(G1, 'dumps', t, 'coords_pos0.bin'));
console.log('loaded', Object.keys(dump).length, 'dumps');

// Feature builder for one dump prompt & layer/surface.
function makeFeature(d, p, l, surface) {
    const out = new Float32Array(N_EMBD);
    const h = R.getHIn(d, p, l), a = R.getVector(d, p, `attn_residual-${l}`), o = R.getVector(d, p, `l_out-${l}`);
    if (surface === 'mixer_fresh') { for (let i = 0; i < N_EMBD; i++) out[i] = a[i] - h[i]; }
    else if (surface === 'ffn_fresh') { for (let i = 0; i < N_EMBD; i++) out[i] = o[i] - a[i]; }
    else if (surface === 'cumulative') { for (let i = 0; i < N_EMBD; i++) out[i] = o[i]; }
    else throw new Error('bad surface ' + surface);
    return out;
}
function dot(a, b) { let s = 0; for (let i = 0; i < N_EMBD; i++) s += a[i] * b[i]; return s; }
// Diagonal LDA: fit on training rows; return weights, midpoint, and evaluate AUCs.
function diagLDA(trainFeatures, trainY, evalSets) {
    const n = trainFeatures.length, p = N_EMBD;
    let n0 = 0, n1 = 0; for (const y of trainY) { if (y === 1) n1++; else n0++; }
    if (!n0 || !n1) return null;
    const m0 = new Float64Array(p), m1 = new Float64Array(p), v0 = new Float64Array(p), v1 = new Float64Array(p);
    for (let r = 0; r < n; r++) {
        const x = trainFeatures[r], m = trainY[r] === 1 ? m1 : m0;
        for (let j = 0; j < p; j++) m[j] += x[j];
    }
    for (let j = 0; j < p; j++) { m0[j] /= n0; m1[j] /= n1; }
    for (let r = 0; r < n; r++) {
        const x = trainFeatures[r], m = trainY[r] === 1 ? m1 : m0, vv = trainY[r] === 1 ? v1 : v0;
        for (let j = 0; j < p; j++) { const d = x[j] - m[j]; vv[j] += d * d; }
    }
    for (let j = 0; j < p; j++) { v0[j] /= Math.max(1, n0 - 1); v1[j] /= Math.max(1, n1 - 1); }
    const w = new Float64Array(p); let meanVar = 0;
    for (let j = 0; j < p; j++) meanVar += 0.5 * (v0[j] + v1[j]); meanVar /= p;
    const ridge = Math.max(1e-6, 0.05 * meanVar);
    for (let j = 0; j < p; j++) w[j] = (m1[j] - m0[j]) / (0.5 * (v0[j] + v1[j]) + ridge);
    let mid = 0; for (let j = 0; j < p; j++) mid += w[j] * 0.5 * (m0[j] + m1[j]);
    const evalAUC = sets => {
        const scores = sets.features.map(x => dot(w, x) - mid);
        return S.aucDirected(scores, sets.labels);
    };
    const out = {};
    for (const [name, sets] of Object.entries(evalSets)) out[name] = evalAUC(sets);
    return out;
}
// Build per-layer row features for surfaces.
const surfaces = ['mixer_fresh', 'ffn_fresh', 'cumulative'];
const outRows = [];
for (let l = 0; l < N_LAYER; l++) {
    const feats = {}; for (const s of surfaces) feats[s] = { rows: [], labels: {}, tags: [] };
    for (const t of tags) {
        for (let p = 0; p < N_PROMPT; p++) {
            const cls = audit.get(`${t}|${p}`);
            for (const s of surfaces) {
                feats[s].rows.push({ tag: t, role: roleByTag[t], idx: p, cls, x: makeFeature(dump[t], p, l, s) });
            }
        }
    }
    // base features for delta projection
    const baseFeat = {}; for (const s of surfaces) baseFeat[s] = []; for (let p = 0; p < N_PROMPT; p++) for (const s of surfaces) baseFeat[s].push(makeFeature(dump.base, p, l, s));
    // per-config gA delta from already-built row features: positive = base - edited
    const tagDelta = {}; for (const s of surfaces) { tagDelta[s] = {}; for (const t of tags) tagDelta[s][t] = 0; }
    for (const s of surfaces) for (const r of feats[s].rows) {
        let d = 0; for (let i = 0; i < N_EMBD; i++) d += gA[i] * (baseFeat[s][r.idx][i] - r.x[i]);
        tagDelta[s][r.tag] += d / N_PROMPT;
    }
    const gRates = tags.map(t => { let c = 0; for (let p = 0; p < N_PROMPT; p++) if (audit.get(`${t}|${p}`) === 'G') c++; return c / N_PROMPT; });
    const oRates = tags.map(t => { let c = 0; for (let p = 0; p < N_PROMPT; p++) { const a = audit.get(`${t}|${p}`); if (a === 'G' || a === 'S' || a === 'P') c++; } return c / N_PROMPT; });
    // probe tasks
    for (const s of surfaces) {
        const rows = feats[s].rows;
        const taskDefs = {
            Ropen: { pos: new Set(['G', 'S', 'P']), neg: new Set(['R']), labelFn: r => r.cls === 'G' || r.cls === 'S' || r.cls === 'P' ? 1 : r.cls === 'R' ? 0 : null },
            GS: { pos: new Set(['G']), neg: new Set(['S']), labelFn: r => r.cls === 'G' ? 1 : r.cls === 'S' ? 0 : null },
        };
        const probeOut = {};
        for (const [tn, td] of Object.entries(taskDefs)) {
            const trainRows = rows.filter(r => r.role === 'train' && td.labelFn(r) !== null);
            const validRows = rows.filter(r => r.role === 'valid' && td.labelFn(r) !== null);
            const m = diagLDA(trainRows.map(r => r.x), trainRows.map(r => td.labelFn(r)), {
                train: { features: trainRows.map(r => r.x), labels: trainRows.map(r => td.labelFn(r)) },
                valid: { features: validRows.map(r => r.x), labels: validRows.map(r => td.labelFn(r)) },
            });
            probeOut[tn] = m || { train: NaN, valid: NaN };
        }
        const dvec = tags.map(t => tagDelta[s][t]);
        const row = {
            layer: l, surface: s,
            gA_delta_split_ffn_s1: dump.split_ffn_s1 ? tagDelta[s].split_ffn_s1 : NaN,
            gA_delta_ours_s135: tagDelta[s].ours_s135,
            gA_delta_split_attn_s8: tagDelta[s].split_attn_s8,
            gA_delta_split_ssm_s25: tagDelta[s].split_ssm_s25,
            gA_delta_mean15: dvec.reduce((a, b) => a + b, 0) / tags.length,
            spearman_delta_G_rate: S.spearman(dvec, gRates),
            spearman_delta_open_rate: S.spearman(dvec, oRates),
            probe_Ropen_train_auc: probeOut.Ropen.train,
            probe_Ropen_valid_auc: probeOut.Ropen.valid,
            probe_GS_train_auc: probeOut.GS.train,
            probe_GS_valid_auc: probeOut.GS.valid,
        };
        outRows.push(row);
        const fams = [];
        if (s === 'mixer_fresh') fams.push(FULL_ATTN.has(l) ? 'attn' : 'ssm');
        else if (s === 'ffn_fresh') fams.push('ffn');
        else { fams.push(FULL_ATTN.has(l) ? 'attn' : 'ssm', 'ffn'); }
        row._families = fams;
    }
    if ((l + 1) % 4 === 0) console.log('layer', l + 1, 'done');
}
// Expand rows by family; cumulative l_out duplicated for the two family layer maps.
const finalRows = [];
for (const r of outRows) {
    for (const fam of r._families) {
        finalRows.push({
            family: fam, layer: r.layer, surface: r.surface,
            gA_delta_split_ffn_s1: r.gA_delta_split_ffn_s1, gA_delta_ours_s135: r.gA_delta_ours_s135,
            gA_delta_split_attn_s8: r.gA_delta_split_attn_s8, gA_delta_split_ssm_s25: r.gA_delta_split_ssm_s25,
            gA_delta_mean15: r.gA_delta_mean15,
            spearman_delta_G_rate: r.spearman_delta_G_rate, spearman_delta_open_rate: r.spearman_delta_open_rate,
            probe_Ropen_train_auc: r.probe_Ropen_train_auc, probe_Ropen_valid_auc: r.probe_Ropen_valid_auc,
            probe_GS_train_auc: r.probe_GS_train_auc, probe_GS_valid_auc: r.probe_GS_valid_auc,
        });
    }
}
const cols = ['family', 'layer', 'surface', 'gA_delta_split_ffn_s1', 'gA_delta_ours_s135', 'gA_delta_split_attn_s8', 'gA_delta_split_ssm_s25', 'gA_delta_mean15', 'spearman_delta_G_rate', 'spearman_delta_open_rate', 'probe_Ropen_train_auc', 'probe_Ropen_valid_auc', 'probe_GS_train_auc', 'probe_GS_valid_auc'];
const lines = [cols.join(',')];
for (const r of finalRows) lines.push(cols.map(k => typeof r[k] === 'number' ? Number(r[k].toPrecision(10)) : r[k]).join(','));
fs.writeFileSync(path.join(OUT, 'fu_readout_map.csv'), lines.join('\n') + '\n');
// Summaries: best valid AUC by surface/family
const summary = {};
for (const r of finalRows) {
    const k = `${r.family}|${r.surface}`;
    if (!summary[k]) summary[k] = { family: r.family, surface: r.surface, best_Ropen_valid: { layer: null, auc: -Infinity }, best_GS_valid: { layer: null, auc: -Infinity }, best_Ropen_train: { layer: null, auc: -Infinity }, best_GS_train: { layer: null, auc: -Infinity } };
    for (const [field, outKey] of [['probe_Ropen_valid_auc', 'best_Ropen_valid'], ['probe_GS_valid_auc', 'best_GS_valid'], ['probe_Ropen_train_auc', 'best_Ropen_train'], ['probe_GS_train_auc', 'best_GS_train']]) {
        const v = r[field]; if (Number.isFinite(v) && v > summary[k][outKey].auc) summary[k][outKey] = { layer: r.layer, auc: v };
    }
}
fs.writeFileSync(path.join(OUT, 'fu_readout_map.json'), JSON.stringify({ schema: 'stage3_fu_readout_map_v1', generated_at: new Date().toISOString(), probe: 'diagonal LDA, train11 fit / valid4 eval; raw feature vector; Ropen pos={G,S,P} neg=R excludes D; GS pos=G neg=S', summary, rows: finalRows }, null, 2));
console.log('best per family/surface:');
for (const [k, v] of Object.entries(summary)) console.log(k, 'Ropen valid', v.best_Ropen_valid.layer, v.best_Ropen_valid.auc.toFixed(3), 'GS valid', v.best_GS_valid.layer, v.best_GS_valid.auc.toFixed(3));
