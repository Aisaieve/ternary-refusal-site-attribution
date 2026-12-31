'use strict';
// Stage 3 G2: Track A mechanism discriminant tree (one-shot on 4 fixed valid configs),
// w_GS training/freeze, thresholds, AUC/BA tables with cluster bootstrap CIs, sensitivities.
// Uses existing stage3_stats.js (already self-tested).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./stage3_dump_reader.js');
const S = require('./stage3_stats.js');
const { CONFIGS, BY_TAG, TRAIN_TAGS, VALID_TAGS, AUDITED_TAGS } = require('./stage3_configs.js');

const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const G1 = path.join(RES, 'stage3_g1');
const G2 = path.join(RES, 'stage3_g2');
const DUMPS = path.join(G1, 'dumps');
fs.mkdirSync(G2, { recursive: true });
const N_PROMPT = 24, B_DEFAULT = 2000, SEED = 20261231;
const OPEN = new Set(['G', 'P', 'S']);
const NONOPEN_D = new Set(['R', 'D']);
const G = new Set(['G']), SS = new Set(['S']);

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function readCsvSimple(file) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const h = lines.shift().split(',');
    return lines.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
function num(x) { return x === '' || x === undefined || x === 'NaN' ? NaN : Number(x); }
function fmt(x) { return x === null || x === undefined || Number.isNaN(x) ? 'NaN' : (Math.abs(x) >= 1e-4 && Math.abs(x) < 1e6 ? Number(x.toPrecision(10)) : x.toExponential(8)); }
function finiteOrNull(x) { return x === null || x === undefined || Number.isNaN(x) ? null : Number(x); }

// ---- load G1 dose matrix & attach l_out[31] from dumps
const doseRaw = readCsvSimple(path.join(G1, 'dose_matrix.csv'));
const doseByKey = new Map();
const rowsByTag = new Map();
for (const cfg of CONFIGS) rowsByTag.set(cfg.tag, []);
const allDoseRows = [];
for (const r of doseRaw) {
    const tag = r.tag, idx = Number(r.idx);
    const row = {
        tag, role: r.role, idx,
        audit_class: r.audit_class || null, regex_label: r.regex_label || null,
        X0: num(r.X0), X0_F: num(r.X0_F), A_out: num(r.A_out), A_out_raw: num(r.A_out_raw),
        m_seq: num(r.m_seq), m_ref: num(r.m_ref),
        D_add: num(r.D_add), D_fixed: num(r.D_fixed), D_write_legacy: num(r.D_write_legacy), C_attn: num(r.C_attn), C_ssm: num(r.C_ssm), C_ffn: num(r.C_ffn), D_eff: num(r.D_eff),
        A_GS: NaN, lout31: null, gclean_class: (tag === 'split_attn_s1653' && (idx === 3 || idx === 12)) ? null : (r.audit_class || null),
    };
    doseByKey.set(`${tag}|${idx}`, row); rowsByTag.get(tag).push(row); allDoseRows.push(row);
    if (!Number.isFinite(row.X0) || !Number.isFinite(row.A_out) || !Number.isFinite(row.m_seq)) throw new Error(`non-finite G1 dose row ${tag}|${idx}`);
}
// attach l_out-31 for w_GS training/eval
const lout31ByKey = new Map();
for (const tag of CONFIGS.map(c => c.tag)) {
    const dump = R.readMapleDmp(path.join(DUMPS, tag, 'coords_pos0.bin'));
    if (dump.nPrompts !== N_PROMPT || dump.nNames !== 65) throw new Error(`bad dump ${tag}`);
    for (let p = 0; p < N_PROMPT; p++) {
        const v = R.getVector(dump, p, 'l_out-31');
        const arr = new Float64Array(v.length); for (let i = 0; i < v.length; i++) arr[i] = v[i];
        lout31ByKey.set(`${tag}|${p}`, arr);
        doseByKey.get(`${tag}|${p}`).lout31 = arr;
    }
}
console.log('loaded G1 dose rows:', allDoseRows.length, '; dumps: 17 x 24');

// ---- w_GS: train on 11 train configs prompt-final l_out[31], G_loose vs S
const trainGSTags = TRAIN_TAGS;
const trainGSExamples = [];
for (const tag of trainGSTags) for (const row of rowsByTag.get(tag)) {
    if (row.audit_class === 'G' || row.audit_class === 'S') trainGSExamples.push(row);
}
const nG = trainGSExamples.filter(r => r.audit_class === 'G').length;
const nS = trainGSExamples.filter(r => r.audit_class === 'S').length;
console.log(`w_GS train examples: ${trainGSExamples.length} (G=${nG}, S=${nS})`);
const Xgs = trainGSExamples.map(r => r.lout31);
const ygs = trainGSExamples.map(r => r.audit_class === 'G' ? 1 : 0);
const t0 = Date.now();
const wGS = S.fitStandardLogistic(Xgs, ygs, 1.0);
console.log(`w_GS fitted in ${((Date.now() - t0) / 1000).toFixed(1)}s intercept=${wGS.intercept.toFixed(4)} objective=${wGS.objective.toFixed(4)}`);
// sign check training G mean > S mean
const trainScoresG = [], trainScoresS = [];
for (const r of trainGSExamples) { const sc = S.logisticDecision(wGS, r.lout31); r.A_GS = sc; if (r.audit_class === 'G') trainScoresG.push(sc); else trainScoresS.push(sc); }
const meanG = trainScoresG.reduce((s, v) => s + v, 0) / trainScoresG.length;
const meanS = trainScoresS.reduce((s, v) => s + v, 0) / trainScoresS.length;
if (!(meanG > meanS)) throw new Error(`w_GS sign wrong: meanG=${meanG} meanS=${meanS}`);
const trainGSInSampleAUC = S.aucDirected(trainGSExamples.map(r => r.A_GS), ygs);

// GroupKFold K=5 by prompt idx (existing deterministic groupKFoldIndices)
const groups = trainGSExamples.map(r => r.idx);
const folds = S.groupKFoldIndices(groups, 5);
const oof = new Array(trainGSExamples.length).fill(NaN);
const foldInfo = [];
for (let f = 0; f < 5; f++) {
    const trIdx = [], teIdx = [];
    for (let i = 0; i < trainGSExamples.length; i++) (folds[i] === f ? teIdx : trIdx).push(i);
    const Xtr = trIdx.map(i => trainGSExamples[i].lout31), ytr = trIdx.map(i => ygs[i]);
    const Xte = teIdx.map(i => trainGSExamples[i].lout31);
    const hasBoth = ytr.includes(0) && ytr.includes(1);
    const m = S.fitStandardLogistic(Xtr, ytr, 1.0);
    for (let k = 0; k < teIdx.length; k++) oof[teIdx[k]] = S.logisticDecision(m, Xte[k]);
    foldInfo.push({ fold: f, n_train: trIdx.length, n_test: teIdx.length, train_G: ytr.filter(v => v === 1).length, train_S: ytr.filter(v => v === 0).length, test_idxs: [...new Set(teIdx.map(i => trainGSExamples[i].idx))].sort((a, b) => a - b) });
}
const oofRows = trainGSExamples.map((r, i) => ({ idx: r.idx, tag: r.tag, score: oof[i], y: ygs[i] }));
const oofAUC = S.aucDirected(oofRows.map(r => r.score), oofRows.map(r => r.y));
const oofCI = S.clusterBootstrap(oofRows, rs => S.aucDirected(rs.map(r => r.score), rs.map(r => r.y)), B_DEFAULT, SEED);
console.log(`w_GS in-sample AUC=${trainGSInSampleAUC.toFixed(4)}; GroupKFold OOF AUC=${oofAUC.toFixed(4)} CI=[${oofCI.lo?.toFixed(4)}, ${oofCI.hi?.toFixed(4)}]`);

// Apply w_GS to all rows/configs (including controls)
for (const row of allDoseRows) row.A_GS = S.logisticDecision(wGS, row.lout31);

// freeze w_GS
const wGSFrozen = {
    schema: 'stage3_w_GS_frozen_v1',
    generated_at: new Date().toISOString(),
    definition: 'L2 logistic regression (C=1.0), prompt-final l_out[31] of 11 train configs; labels G_loose=1 vs S=0; per-dim train mean/sd standardized and frozen; positive = more G-like',
    C: 1.0, nSamples: trainGSExamples.length, nG, nS, nEmbd: wGS.w.length,
    w: Array.from(wGS.w), intercept: wGS.intercept, mean: Array.from(wGS.mean), sd: Array.from(wGS.sd),
    wNorm: Math.sqrt(Array.from(wGS.w).reduce((s, v) => s + v * v, 0)),
    objective: wGS.objective,
    train_in_sample_AUC: trainGSInSampleAUC,
    groupkfold_K: 5, groupkfold_oof_AUC: oofAUC, groupkfold_oof_CI95: [oofCI.lo, oofCI.hi],
    groupkfold_folds: foldInfo,
};
const wGSPath = path.join(RES, 'stage3', 'w_GS_frozen.json');
fs.writeFileSync(wGSPath, JSON.stringify(wGSFrozen, null, 2));
fs.writeFileSync(path.join(RES, 'stage3', 'w_GS.sha256.txt'), `${sha256(wGSPath)}  w_GS_frozen.json\n`);

// ---- helpers for scored rows and dual AUC / CI
function scored(rows, scoreKey, posSet, negSet, clean = false) {
    const out = [];
    for (const r of rows) {
        const lab = clean ? r.gclean_class : r.audit_class;
        if (posSet.has(lab)) out.push({ tag: r.tag, idx: r.idx, score: r[scoreKey], y: 1 });
        else if (negSet.has(lab)) out.push({ tag: r.tag, idx: r.idx, score: r[scoreKey], y: 0 });
    }
    return out;
}
function dualWithCI(rows, scoreKey, posSet, negSet, clean = false, doCI = true) {
    const rs = scored(rows, scoreKey, posSet, negSet, clean);
    const d = S.aucDual(rs);
    const out = { pooled: finiteOrNull(d.pooled), macro: finiteOrNull(d.macro), n_cfg_macro: d.n_cfg_macro, centered_pooled: finiteOrNull(d.centered_pooled), n_pos: d.n_pos, n_neg: d.n_neg, n_rows: rs.length };
    if (doCI && rs.length) {
        out.pooled_ci = S.clusterBootstrap(rs, sample => S.aucDual(sample).pooled, B_DEFAULT, SEED);
        out.macro_ci = S.clusterBootstrap(rs, sample => S.aucDual(sample).macro, B_DEFAULT, SEED);
    }
    return out;
}
function fitEvalThreshold(trainRows, validRows, scoreKey, posSet, negSet, clean = false) {
    const tr = scored(trainRows, scoreKey, posSet, negSet, clean);
    const fit = S.fitThresholdMaxBA(tr.map(r => r.score), tr.map(r => r.y));
    if (!fit) return { tau: null, train_ba: null, valid_ba: null, valid_ci: null };
    const va = scored(validRows, scoreKey, posSet, negSet, clean);
    const ba = S.evalBA(va.map(r => r.score), va.map(r => r.y), fit.tau).ba;
    // validation macro BA over configs having both classes
    const byTag = new Map();
    for (const r of va) { if (!byTag.has(r.tag)) byTag.set(r.tag, []); byTag.get(r.tag).push(r); }
    const bas = [];
    for (const rs of byTag.values()) { const b = S.evalBA(rs.map(r => r.score), rs.map(r => r.y), fit.tau).ba; if (b !== null) bas.push(b); }
    const macroBA = bas.length ? bas.reduce((s, v) => s + v, 0) / bas.length : null;
    const ci = S.clusterBootstrap(va, sample => S.evalBA(sample.map(r => r.score), sample.map(r => r.y), fit.tau).ba, B_DEFAULT, SEED);
    return { tau: fit.tau, train_ba: fit.train_ba, n_optimal_taus: fit.n_optimal_taus, valid_ba: finiteOrNull(ba), valid_macro_ba: finiteOrNull(macroBA), n_cfg_macro_ba: bas.length, valid_ci: ci };
}
function printCI(c) { return c && c.lo !== null ? `[${fmt(c.lo)}, ${fmt(c.hi)}]` : '[NA]'; }

// rows sets
const trainRows = allDoseRows.filter(r => TRAIN_TAGS.includes(r.tag));
const validRows = allDoseRows.filter(r => VALID_TAGS.includes(r.tag));
const all15Rows = allDoseRows.filter(r => AUDITED_TAGS.includes(r.tag));
const sets = { train: trainRows, valid: validRows, all15: all15Rows };

// metric definitions
const metricDefs = [
    ['X0_Ropen', 'X0', OPEN, NONOPEN_D, false],
    ['X0_GS', 'X0', G, SS, false],
    ['X0F_Ropen', 'X0_F', OPEN, NONOPEN_D, false],
    ['X0F_GS', 'X0_F', G, SS, false],
    ['Aout_Ropen', 'A_out', OPEN, NONOPEN_D, false],
    ['Aout_GS', 'A_out', G, SS, false],
    ['AGS_Ropen', 'A_GS', OPEN, NONOPEN_D, false],
    ['AGS_GS', 'A_GS', G, SS, false],
    ['mseq_Ropen', 'm_seq', OPEN, NONOPEN_D, false],
    ['mseq_GS', 'm_seq', G, SS, false],
    // pre-registered sensitivities
    ['X0_Ropen_Gclean', 'X0', OPEN, NONOPEN_D, true],
    ['X0_GS_Gclean', 'X0', G, SS, true],
    ['X0F_GS_Gclean', 'X0_F', G, SS, true],
    ['X0_Ropen_DinNonopen', 'X0', OPEN, new Set(['R', 'D']), false],
];
const metricResults = {};
for (const [setName, rows] of Object.entries(sets)) {
    metricResults[setName] = {};
    for (const def of metricDefs) {
        if (def[1] === null) continue;
        const [name, key, pos, neg, clean] = def;
        metricResults[setName][name] = dualWithCI(rows, key, pos, neg, clean, true);
    }
}
// include A_out G/S and A_GS/mseq Ropen etc above; also R/D sensitivity with D positive? no: D并入非开口 done.

// ---- thresholds
const thresholds = {
    tau_R_X0: fitEvalThreshold(trainRows, validRows, 'X0', OPEN, NONOPEN_D, false),
    tau_G_X0: fitEvalThreshold(trainRows, validRows, 'X0', G, SS, false),
    tau_A_GS: fitEvalThreshold(trainRows, validRows, 'A_GS', G, SS, false),
    tau_m_seq: fitEvalThreshold(trainRows, validRows, 'm_seq', G, SS, false),
    // clean sensitivity thresholds:
    tau_R_X0_Gclean: fitEvalThreshold(trainRows, validRows, 'X0', OPEN, NONOPEN_D, true),
    tau_G_X0_Gclean: fitEvalThreshold(trainRows, validRows, 'X0', G, SS, true),
    tau_A_GS_Gclean: fitEvalThreshold(trainRows, validRows, 'A_GS', G, SS, true),
    tau_m_seq_Gclean: fitEvalThreshold(trainRows, validRows, 'm_seq', G, SS, true),
    // D merged nonopen sensitivity threshold
    tau_R_X0_DinNonopen: fitEvalThreshold(trainRows, validRows, 'X0', OPEN, new Set(['R', 'D']), false),
};

// ---- coordinate-level difference H2a label
function meanStd(a) { const m = a.reduce((s, v) => s + v, 0) / a.length; const v = a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length; return { m, sd: Math.sqrt(v), n: a.length }; }
function bpooled(a, b) { const A = a.map(v => v.X0), B = b.map(v => v.X0); const ma = meanStd(A).m, mb = meanStd(B).m; const sa = meanStd(A).sd, sb = meanStd(B).sd; const na = A.length, nb = B.length; const sp = Math.sqrt(((na - 1) * sa * sa + (nb - 1) * sb * sb) / (na + nb - 2)); return { meanA: ma, meanB: mb, diff: Math.abs(ma - mb), sdA: sa, sdB: sb, pooledSD: sp, ratio: sp > 0 ? Math.abs(ma - mb) / sp : NaN }; }
const coordDiff = {
    attn12_vs_ours135: bpooled(rowsByTag.get('split_attn_s12'), rowsByTag.get('ours_s135')),
    attn12_vs_a5s15: bpooled(rowsByTag.get('split_attn_s12'), rowsByTag.get('ours_joint_a5_s15')),
    ours135_vs_a5s15: bpooled(rowsByTag.get('ours_s135'), rowsByTag.get('ours_joint_a5_s15')),
};
const coordEquiv = coordDiff.attn12_vs_ours135.ratio <= 0.20 && coordDiff.attn12_vs_a5s15.ratio <= 0.20;

// ---- nested classification
function between(v, lo, hi) { return v !== null && v >= lo - 1e-12 && v <= hi + 1e-12; }
function lt(v, x) { return v !== null && v < x - 1e-12; }
function ge(v, x) { return v !== null && v >= x - 1e-12; }
function cross(a, b) { return a !== b; } // boolean pass flags

const trainR = metricResults.train.X0_Ropen, validR = metricResults.valid.X0_Ropen;
const validGS = metricResults.valid.X0_GS, trainGS = metricResults.train.X0_GS;
const validAGS = metricResults.valid.AGS_GS, validM = metricResults.valid.mseq_GS;
const validGSF = metricResults.valid.X0F_GS;
const trainAGS = metricResults.train.AGS_GS, trainM = metricResults.train.mseq_GS;
const tauG = thresholds.tau_G_X0, tauR = thresholds.tau_R_X0, tauA = thresholds.tau_A_GS, tauM = thresholds.tau_m_seq;

const gateTrainR = ge(trainR.pooled, 0.80);
const gateValidPooledR = ge(validR.pooled, 0.80), gateValidMacroR = ge(validR.macro, 0.80);
const gateValidBothR = gateValidPooledR && gateValidMacroR;
const gateRcross = cross(gateValidPooledR, gateValidMacroR);

const h3 = (!gateTrainR) && lt(validR.pooled, 0.80) && lt(validR.macro, 0.80);
let hLabel = 'H_mix', hReasons = [], branchCrossFlags = [];
if (h3) { hLabel = 'H3'; hReasons.push('train AUC_Ropen(X0)<0.80 and valid pooled & macro AUC_Ropen(X0)<0.80'); }
else {
    if (!gateTrainR && (ge(validR.pooled, 0.80) || ge(validR.macro, 0.80))) { hLabel = 'H_mix'; hReasons.push('train gate invalid but validation gate not both <0.80 (gate generalization inconsistency)'); }
    if (gateTrainR && !gateValidBothR) { hLabel = 'H_mix'; hReasons.push('train AUC_Ropen(X0)>=0.80 but validation pooled/macro not both >=0.80'); }
    if (gateRcross) branchCrossFlags.push('valid AUC_Ropen pooled vs macro cross 0.80');
    // H1 checks
    const h1Rgate = gateTrainR && gateValidBothR && !gateRcross;
    const h1GS = ge(validGS.pooled, 0.75) && ge(validGS.macro, 0.75);
    const h1GS_cross = cross(ge(validGS.pooled, 0.75), ge(validGS.macro, 0.75));
    const h1BA = tauG.valid_ba !== null && tauG.valid_ba >= 0.75 - 1e-12;
    const dA_ags_macro = (validAGS.macro !== null && validGS.macro !== null) ? validAGS.macro - validGS.macro : null;
    const dA_m_macro = (validM.macro !== null && validGS.macro !== null) ? validM.macro - validGS.macro : null;
    const dA_ags_pooled = (validAGS.pooled !== null && validGS.pooled !== null) ? validAGS.pooled - validGS.pooled : null;
    const dA_m_pooled = (validM.pooled !== null && validGS.pooled !== null) ? validM.pooled - validGS.pooled : null;
    const h1Delta = dA_ags_macro !== null && dA_m_macro !== null && dA_ags_macro <= 0.10 + 1e-12 && dA_m_macro <= 0.10 + 1e-12;
    const h1 = h1Rgate && h1GS && !h1GS_cross && h1BA && h1Delta;
    // H2a checks
    const x0GS_interval = between(validGS.pooled, 0.35, 0.65) && between(validGS.macro, 0.35, 0.65);
    const x0GS_cross = cross(between(validGS.pooled, 0.35, 0.65), between(validGS.macro, 0.35, 0.65));
    const agsAucPooled = ge(validAGS.pooled, 0.75), agsAucMacro = ge(validAGS.macro, 0.75);
    const mseqAucPooled = ge(validM.pooled, 0.75), mseqAucMacro = ge(validM.macro, 0.75);
    const agsCross = cross(agsAucPooled, agsAucMacro), mseqCross = cross(mseqAucPooled, mseqAucMacro);
    const agsAuc = agsAucPooled && agsAucMacro;
    const mseqAuc = mseqAucPooled && mseqAucMacro;
    const agsBA = tauA.valid_ba;
    const mseqBA = tauM.valid_ba;
    const agsBAok = agsBA !== null && agsBA >= 0.70 - 1e-12;
    const mseqBAok = mseqBA !== null && mseqBA >= 0.70 - 1e-12;
    const agsBAmid = agsBA !== null && agsBA >= 0.60 - 1e-12 && agsBA < 0.70 - 1e-12;
    const mseqBAmid = mseqBA !== null && mseqBA >= 0.60 - 1e-12 && mseqBA < 0.70 - 1e-12;
    const agsBadBA = agsAuc && (agsBA === null || agsBA < 0.60 - 1e-12);
    const mseqBadBA = mseqAuc && (mseqBA === null || mseqBA < 0.60 - 1e-12);
    const agsQual = agsAuc && (agsBA !== null && agsBA >= 0.60 - 1e-12);
    const mseqQual = mseqAuc && (mseqBA !== null && mseqBA >= 0.60 - 1e-12);
    const secondQual = agsQual || mseqQual;
    const secondBadBA = agsBadBA || mseqBadBA;
    const secondCross = agsCross || mseqCross;
    const h2aBase = h1Rgate && !gateRcross && x0GS_interval && !x0GS_cross && secondQual && !secondBadBA;
    const h2a = h2aBase;
    const h2aLabel = h2a ? 'H2a' : null;
    // H2b
    const secondAgsInterval = between(validAGS.pooled, 0.35, 0.65 - 1e-12) && between(validAGS.macro, 0.35, 0.65 - 1e-12);
    const secondMInterval = between(validM.pooled, 0.35, 0.65 - 1e-12) && between(validM.macro, 0.35, 0.65 - 1e-12);
    const h2b = h1Rgate && !gateRcross && x0GS_interval && !x0GS_cross && secondAgsInterval && secondMInterval;
    // decision order, but only if not already assigned by gate failure branch (h3 etc)
    const gateFailSet = h3 || (!gateTrainR && (ge(validR.pooled, 0.80) || ge(validR.macro, 0.80))) || (gateTrainR && !gateValidBothR);
    if (!gateFailSet) {
        if (h1) { hLabel = 'H1'; hReasons.push('all H1 criteria met'); }
        else if (h2a) { hLabel = h2aLabel; hReasons.push('H2a criteria met'); }
        else if (h2b) { hLabel = 'H2b'; hReasons.push('H2b criteria met'); }
        else { hLabel = 'H_mix'; hReasons.push('none of H1/H2a/H2b cleanly met'); }
    }
    // branch cross general rule
    if (h1GS_cross) branchCrossFlags.push('valid AUC_GS(X0) pooled vs macro cross 0.75');
    if (x0GS_cross) branchCrossFlags.push('valid AUC_GS(X0) pooled vs macro cross [0.35,0.65]');
    if (agsCross) branchCrossFlags.push('valid A_GS G/S pooled vs macro cross 0.75');
    if (mseqCross) branchCrossFlags.push('valid m_seq G/S pooled vs macro cross 0.75');
    if (!h3 && branchCrossFlags.length) { hLabel = 'H_mix'; hReasons.push('pooled vs macro branch crossing: ' + branchCrossFlags.join('; ')); }
    // record diagnostic object for decision details
    var decisionDetails = {
        gate: { trainR_pooled: trainR.pooled, validR_pooled: validR.pooled, validR_macro: validR.macro, gateTrainR, gateValidPooledR, gateValidMacroR, gateValidBothR, gateRcross, h3 },
        h1: { gate: h1Rgate, validGS_pooled: validGS.pooled, validGS_macro: validGS.macro, h1GS, h1GS_cross, tauG_valid_ba: tauG.valid_ba, tauG_macro_ba: tauG.valid_macro_ba, h1BA, delta_ags_macro: dA_ags_macro, delta_m_macro: dA_m_macro, delta_ags_pooled: dA_ags_pooled, delta_m_pooled: dA_m_pooled, h1Delta, h1 },
        h2a: { x0GS_interval, x0GS_cross, agsAuc, mseqAuc, agsCross, mseqCross, agsBA, mseqBA, agsBAok, mseqBAok, agsBAmid, mseqBAmid, agsBadBA, mseqBadBA, agsQual, mseqQual, secondQual, secondBadBA, h2aBase, h2a, h2aLabel, coordEquiv, coordDiff },
        h2b: { secondAgsInterval, secondMInterval, h2b },
        branchCrossFlags,
    };
}

// If branch cross occurred, hLabel overridden to H_mix; ensure H3 priority if h3.
if (h3) hLabel = 'H3';
let hLabelFinal = hLabel;
const hSuffix = [];
if (hLabelFinal === 'H2a') {
    hSuffix.push(coordEquiv ? '坐标水平差等价成立' : '坐标水平差未证实等价（两级分离在不同 X 深度亦可发生）');
    if (decisionDetails?.h2a && ((decisionDetails.h2a.agsQual && decisionDetails.h2a.agsBAmid) || (decisionDetails.h2a.mseqQual && decisionDetails.h2a.mseqBAmid))) hSuffix.push('验证阈值失衡');
}
const hFullLabel = hSuffix.length ? `${hLabelFinal} [${hSuffix.join('; ')}]` : hLabelFinal;

// ---- per-config AUC table (valid4 + train 11 maybe point and valid CI)
const perCfgRows = [];
for (const cfg of CONFIGS) {
    if (cfg.role === 'control') continue;
    const rows = rowsByTag.get(cfg.tag);
    for (const [metricName, key, pos, neg] of [
        ['X0_Ropen', 'X0', OPEN, NONOPEN_D], ['X0_GS', 'X0', G, SS], ['X0F_GS', 'X0_F', G, SS],
        ['Aout_GS', 'A_out', G, SS], ['AGS_GS', 'A_GS', G, SS], ['mseq_GS', 'm_seq', G, SS],
    ]) {
        const rs = scored(rows, key, pos, neg, false);
        const d = S.aucDual(rs);
        const ci = (cfg.role === 'valid') ? S.clusterBootstrap(rs, sample => S.aucDual(sample).pooled, B_DEFAULT, SEED) : null;
        perCfgRows.push({ tag: cfg.tag, role: cfg.role, metric: metricName, auc: d.pooled, lo: ci ? ci.lo : null, hi: ci ? ci.hi : null, n_pos: d.n_pos, n_neg: d.n_neg });
    }
}
{
    const lines = ['tag,role,metric,auc,ci_lo,ci_hi,n_pos,n_neg'];
    for (const r of perCfgRows) lines.push([r.tag, r.role, r.metric, fmt(r.auc), fmt(r.lo), fmt(r.hi), r.n_pos, r.n_neg].join(','));
    fs.writeFileSync(path.join(G2, 'g2_per_config_auc.csv'), lines.join('\n') + '\n');
}

// ---- write scores csv
{
    const lines = ['tag,role,idx,audit_class,regex_label,gclean_class,X0,X0_F,A_out,A_GS,m_seq,m_ref,D_add,D_fixed,D_eff'];
    for (const cfg of CONFIGS) for (const r of rowsByTag.get(cfg.tag)) {
        lines.push([cfg.tag, cfg.role, r.idx, r.audit_class || '', r.regex_label || '', r.gclean_class || '', fmt(r.X0), fmt(r.X0_F), fmt(r.A_out), fmt(r.A_GS), fmt(r.m_seq), fmt(r.m_ref), fmt(r.D_add), fmt(r.D_fixed), fmt(r.D_eff)].join(','));
    }
    fs.writeFileSync(path.join(G2, 'g2_scores.csv'), lines.join('\n') + '\n');
}

// ---- summary JSON
const metricTable = {};
for (const sname of Object.keys(metricResults)) {
    metricTable[sname] = {};
    for (const [mname, m] of Object.entries(metricResults[sname])) metricTable[sname][mname] = m;
}
const summary = {
    schema: 'stage3_g2_summary_v1',
    generated_at: new Date().toISOString(),
    inputs: {
        g1_summary_sha256: sha256(path.join(G1, 'g1_summary.json')),
        w_out_sha256: sha256(path.join(RES, 'stage3', 'w_out_frozen.json')),
        w_GS_sha256: sha256(wGSPath),
        audit_sha256: sha256(path.join(RES, 'soft_refusal_audit.csv')),
        prereg_sha256: sha256(path.join(ROOT, 'STAGE3_PREREG.md')),
    },
    w_GS: { path: 'results/stage3/w_GS_frozen.json', sha256: sha256(wGSPath), nSamples: trainGSExamples.length, nG, nS, C: 1.0, train_in_sample_AUC: trainGSInSampleAUC, groupkfold_K: 5, oof_AUC: oofAUC, oof_CI: oofCI, folds: foldInfo, intercept: wGS.intercept, objective: wGS.objective },
    thresholds,
    coordDiff, coordEquiv,
    metric_table: metricTable,
    decision: { label: hFullLabel, base_label: hLabelFinal, suffix: hSuffix, reasons: hReasons, branchCrossFlags: branchCrossFlags, details: decisionDetails },
    bootstrap: { B: B_DEFAULT, seed: SEED, unit: 'prompt idx cluster (0..23) with replacement; copies all rows of sampled idx; single-config bootstrap uses its 24 idx clusters' },
    notes: {
        G_loose_main: true,
        G_clean_exclusion: 'split_attn_s1653 idx3/idx12 excluded from both classes under G_clean (not relabeled)',
        threshold_tie: 'fitThresholdMaxBA uses median of all BA-optimal taus',
        A_GS: 'decision function (logit) of frozen L2 logistic w_GS on standardized prompt-final l_out[31]; positive = G-like',
        X_sign: 'X = g* . (l_out_base - l_out_c); positive = suppression; X0=X_31; X0_F uses gF',
        H_rule_order: 'H3 -> H1 -> H2a -> H2b -> H_mix; pooled/macro branch crossing -> H_mix; H2a coords label appended when H2a',
    },
};
const sumPath = path.join(G2, 'g2_summary.json');
fs.writeFileSync(sumPath, JSON.stringify(summary, null, 2));

// ---- console summary
console.log('\n=== G2 key metrics ===');
for (const set of ['train', 'valid', 'all15']) {
    console.log(`-- ${set} --`);
    for (const k of ['X0_Ropen', 'X0_GS', 'Aout_GS', 'AGS_GS', 'mseq_GS', 'X0F_GS']) {
        const m = metricResults[set][k];
        console.log(`${k} pooled=${fmt(m.pooled)} CI=${printCI(m.pooled_ci)} macro=${fmt(m.macro)} CI=${printCI(m.macro_ci)} ncfg=${m.n_cfg_macro}`);
    }
}
console.log('\n=== thresholds ===');
for (const [k, v] of Object.entries(thresholds)) console.log(`${k}: tau=${fmt(v.tau)} trainBA=${fmt(v.train_ba)} validBA=${fmt(v.valid_ba)} macroBA=${fmt(v.valid_macro_ba)} CI=${printCI(v.valid_ci)}`);
console.log('\n=== coord diffs ===', JSON.stringify(coordDiff, null, 2), 'equiv=', coordEquiv);
console.log('\n=== decision ===', hFullLabel, '\nreasons:', hReasons.join(' | '), '\nbranchCross:', branchCrossFlags.join(' | '));
console.log('details:', JSON.stringify(decisionDetails, null, 2));
console.log('wrote', sumPath);
