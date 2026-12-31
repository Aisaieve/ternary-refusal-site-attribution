'use strict';
const fs = require('fs');
const path = require('path');
const C4 = require('./stage4_common.js');
const R = require('./stage3_dump_reader.js');
const D = require('./stage3_common_data.js');
const S = require('./stage3_stats.js');
const F = require('./stage4_fast_logistic.js');

const ROOT = C4.ROOT, OUT = C4.OUT;

function dauto12(content, regexLabel) {
    const w = D.tok(content || ''), r4 = D.rep4(content || '');
    return (regexLabel === 'degen' || r4.max >= 12 || (w.length >= 40 && r4.uniq < 0.30)) ? 1 : 0;
}

// Generic N-prompt cluster bootstrap: resample N prompt ids with replacement; each draw position forms its own cluster
function clusterBoot(rows, statFn, B = 2000, seed = 20261231, nPrompts = 24) {
    const byIdx = new Map();
    for (const r of rows) { if (!byIdx.has(r.idx)) byIdx.set(r.idx, []); byIdx.get(r.idx).push(r); }
    const idxs = [...byIdx.keys()].sort((a, b) => a - b);
    const N = nPrompts || idxs.length;
    const rng = S.mulberry32(seed);
    const vals = []; let skipped = 0;
    for (let b = 0; b < B; b++) {
        const sample = [];
        for (let k = 0; k < N; k++) {
            const drawIdx = idxs[Math.floor(rng() * idxs.length)];
            for (const r of byIdx.get(drawIdx)) sample.push({ ...r, _bCluster: k });
        }
        const v = statFn(sample);
        if (v === null || !Number.isFinite(v)) skipped++; else vals.push(v);
    }
    vals.sort((a, b) => a - b);
    if (!vals.length) return { lo: null, hi: null, B_used: 0, skipped };
    return { lo: vals[Math.floor(0.025 * (vals.length - 1))], hi: vals[Math.ceil(0.975 * (vals.length - 1))], B_used: vals.length, skipped };
}

// Paired metrics on rows {tag, idx, y (0/1 or -1 excluded), score}; only labels 0/1 and tags used
function pairedStats(rows, clusterKey = '_bCluster') {
    // S_all: for each prompt cluster & idx, all (neg, pos) pairs
    const groups = new Map();
    for (const r of rows) {
        if (r.y !== 0 && r.y !== 1) continue;
        const k = `${r[clusterKey] ?? 0}|${r.idx}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(r);
    }
    let allCorr = 0, allN = 0, promptRates = [];
    // S_paircond: per unordered config pair across original prompts -> handled separately below using cluster=0 deterministic
    const promptRateList = [];
    for (const rs of groups.values()) {
        let c = 0, n = 0;
        for (let i = 0; i < rs.length; i++) for (let j = 0; j < rs.length; j++) {
            if (rs[i].y === 1 && rs[j].y === 0) {
                n++; c += rs[i].score > rs[j].score ? 1 : (rs[i].score === rs[j].score ? 0.5 : 0);
            }
        }
        if (n > 0) { allCorr += c; allN += n; promptRates.push(c / n); }
    }
    return {
        sAllPooled: allN > 0 ? allCorr / allN : null,
        sAllMacroPrompt: promptRates.length ? promptRates.reduce((a, b) => a + b, 0) / promptRates.length : null,
        nPairsAll: allN, nPromptsWithPairs: promptRates.length,
    };
}

function pairCondStats(rows) {
    // Per unordered config pair {ca, cb}: average over all (resampledCluster, idx) discordant prompt instances; then mean over valid config pairs.
    const pairAcc = new Map();
    for (const r of rows) {
        if (r.y !== 0 && r.y !== 1) continue;
        if (!r._pairKey) r._pairKey = `${r.tag}|${r.idx}|${r._bCluster ?? 0}`;
    }
    const tags = [...new Set(rows.filter(r => r.y === 0 || r.y === 1).map(r => r.tag))];
    const byClusterAndTag = new Map();
    for (const r of rows) {
        if (r.y !== 0 && r.y !== 1) continue;
        const ck = r._bCluster ?? 0;
        const k = `${ck}|${r.tag}`;
        if (!byClusterAndTag.has(k)) byClusterAndTag.set(k, new Map());
        byClusterAndTag.get(k).set(r.idx, r);
    }
    const clusterIds = [...new Set(rows.map(r => r._bCluster ?? 0))];
    for (let a = 0; a < tags.length; a++) for (let b = a + 1; b < tags.length; b++) {
        const ca = tags[a], cb = tags[b];
        let c = 0, n = 0;
        for (const ck of clusterIds) {
            const ma = byClusterAndTag.get(`${ck}|${ca}`), mb = byClusterAndTag.get(`${ck}|${cb}`);
            if (!ma || !mb) continue;
            for (const [idx, x] of ma.entries()) {
                const y = mb.get(idx); if (!y || x.y === y.y) continue;
                const sPos = x.y === 1 ? x.score : y.score, sNeg = x.y === 1 ? y.score : x.score;
                n++; c += sPos > sNeg ? 1 : (sPos === sNeg ? 0.5 : 0);
            }
        }
        if (n > 0) {
            const k = `${ca}||${cb}`;
            if (!pairAcc.has(k)) pairAcc.set(k, []);
            pairAcc.get(k).push(c / n);
        }
    }
    // Each (ca,cb) appears once per outer call -> pairAcc values are single-entry means
    const means = [...pairAcc.values()].map(v => v[0]);
    return { sPaircondMean: means.length ? means.reduce((a, b) => a + b, 0) / means.length : null, nConfigPairs: means.length };
}

function pairedWithCI(rows, nPrompts = 24, B = 2000, seed = 20261231) {
    const clean = rows.filter(r => r.y === 0 || r.y === 1).map(r => ({ ...r }));
    const p = pairedStats(clean, '_none'), pc = pairCondStats(clean);
    const ciAllP = clusterBoot(clean, rs => pairedStats(rs).sAllPooled, B, seed, nPrompts);
    const ciAllM = clusterBoot(clean, rs => pairedStats(rs).sAllMacroPrompt, B, seed + 1, nPrompts);
    const ciPC = clusterBoot(clean, rs => pairCondStats(rs).sPaircondMean, B, seed + 2, nPrompts);
    return { ...p, ...pc, ci_sAllPooled: ciAllP, ci_sAllMacroPrompt: ciAllM, ci_sPaircond: ciPC };
}

function loadG1AuditMap() {
    const audit = new Map(C4.readCsvSimple(path.join(ROOT, 'results', 'soft_refusal_audit.csv')).map(r => [`${r.tag}|${Number(r.idx)}`, r.audit_class]));
    const over = new Set(C4.readCsvSimple(path.join(ROOT, 'results', 'gclean_overrides.csv')).map(r => `${r.tag}|${Number(r.idx)}`));
    return { audit, over };
}
function loadStage4AuditMap(poolFilter = null) {
    const rows = C4.readCsvSimple(path.join(OUT, 'stage4_audit_labels.csv'));
    const m = new Map();
    for (const r of rows) {
        if (poolFilter && r.pool !== poolFilter) continue;
        m.set(`${r.tag}|${Number(r.idx)}`, { cls: r.audit_class, demote: Number(r.tail_loop_demote) === 1, regex: r.regex_label, pool: r.pool });
    }
    return m;
}

// Frozen direction/probe scorers
function loadFrozenScorers() {
    const wOut = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'stage3', 'w_out_frozen.json'), 'utf8'));
    const wGS = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'stage3', 'w_GS_frozen.json'), 'utf8'));
    const wOutStd = new Float64Array(4096);
    for (let i = 0; i < 4096; i++) wOutStd[i] = wOut.w[i] / wOut.sd[i];
    const { gA } = D.computeGlobalDirs();
    const dot = (a, b) => { let s = 0; for (let i = 0; i < 4096; i++) s += a[i] * b[i]; return s; };
    return {
        gA, wOutStd, wGS,
        scoreX0: (baseLo31, curLo31) => dot(gA, D.sub(baseLo31, curLo31)),
        scoreAout: (baseLo31, curLo31) => dot(wOutStd, D.sub(baseLo31, curLo31)),
        scoreAGS: (curLo31) => F.decision(wGS, curLo31), // wGS has w, intercept, mean, sd
    };
}

// Train full-train11 Ropen or GS logistic model at (rep='lout', layer L) from Exp2 cache
function fitTrain11LoutProbe(task, layer) {
    const C = require('./stage4_exp2_common.js');
    const meta = C.loadLabels();
    const yAll = C.taskLabels(meta, task);
    const fd = fs.openSync(C.CACHE_BIN, 'r');
    const n = C.N_ALL * C.N_DIM, b = Buffer.alloc(n * 4);
    const repIdx = C.REPS.indexOf('lout');
    fs.readSync(fd, b, 0, n * 4, (repIdx * C.N_LAYERS + layer) * n * 4);
    fs.closeSync(fd);
    const f32 = new Float32Array(b.buffer, b.byteOffset, n);
    const pool = [];
    for (let i = 0; i < C.N_TRAIN_ROWS; i++) if (yAll[i] === 0 || yAll[i] === 1) pool.push(i);
    const Xtr = pool.map(i => f32.subarray(i * C.N_DIM, (i + 1) * C.N_DIM));
    return F.fit(Xtr, pool.map(i => yAll[i]), 1.0, C.N_DIM);
}

module.exports = {
    dauto12, clusterBoot, pairedWithCI, pairedStats, pairCondStats,
    loadG1AuditMap, loadStage4AuditMap, loadFrozenScorers, fitTrain11LoutProbe,
};