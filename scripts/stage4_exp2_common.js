'use strict';
const fs = require('fs');
const path = require('path');
const C4 = require('./stage4_common.js');
const R = require('./stage3_dump_reader.js');
const S = require('./stage3_stats.js');
const D = require('./stage3_common_data.js');
const { TRAIN_TAGS, VALID_TAGS, AUDITED_TAGS } = require('./stage3_configs.js');

const ROOT = C4.ROOT, OUT = C4.OUT;
const REPS = ['lout', 'mix', 'ffn', 'ares'];
const N_DIM = 4096, N_LAYERS = 32, N_TRAIN_ROWS = 264, N_VALID_ROWS = 96, N_ALL = 360;
const CACHE_BIN = path.join(OUT, 'exp2_feat_cache.bin');

function buildFeatureCache() {
    const metaPath = path.join(OUT, 'exp2_feat_cache_meta.json');
    if (fs.existsSync(CACHE_BIN) && fs.existsSync(metaPath)) {
        const st = fs.statSync(CACHE_BIN);
        const expected = REPS.length * N_LAYERS * N_ALL * N_DIM * 4;
        if (st.size === expected) { console.log('[exp2 cache] valid feature cache exists'); return; }
    }
    const t0 = Date.now();
    const tags = [...TRAIN_TAGS, ...VALID_TAGS];
    const dumps = tags.map(t => R.readMapleDmp(path.join(C4.G1_DUMPS, t, 'coords_pos0.bin')));
    const fd = fs.openSync(CACHE_BIN, 'w');
    const blockBytes = N_ALL * N_DIM * 4;
    const blockBuf = Buffer.alloc(blockBytes);
    for (let rIdx = 0; rIdx < REPS.length; rIdx++) {
        const rep = REPS[rIdx];
        for (let l = 0; l < N_LAYERS; l++) {
            let rowPos = 0;
            for (const d of dumps) {
                for (let p = 0; p < 24; p++) {
                    const ar = R.getVector(d, p, `attn_residual-${l}`);
                    const lo = R.getVector(d, p, `l_out-${l}`);
                    let h;
                    if (l === 0) h = R.getVector(d, p, 'h_in-0');
                    else h = R.getVector(d, p, `l_out-${l - 1}`);
                    const baseFloat = rowPos * N_DIM * 4;
                    for (let j = 0; j < N_DIM; j++) {
                        let v;
                        if (rep === 'lout') v = lo[j];
                        else if (rep === 'mix') v = ar[j] - h[j];
                        else if (rep === 'ffn') v = lo[j] - ar[j];
                        else v = ar[j];
                        blockBuf.writeFloatLE(v, baseFloat + j * 4);
                    }
                    rowPos++;
                }
            }
            if (rowPos !== N_ALL) throw new Error('rowPos mismatch');
            fs.writeSync(fd, blockBuf, 0, blockBytes, (rIdx * N_LAYERS + l) * blockBytes);
        }
        console.log(`[exp2 cache] wrote rep=${rep} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    }
    fs.closeSync(fd);
    fs.writeFileSync(metaPath, JSON.stringify({ schema: 'exp2_feat_cache_v1', reps: REPS, nTrainRows: N_TRAIN_ROWS, nValidRows: N_VALID_ROWS, nDim: N_DIM, tags, trainTags: TRAIN_TAGS, validTags: VALID_TAGS }, null, 2) + '\n');
    console.log(`[exp2 cache] built in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

function loadLabels() {
    const auditRows = C4.readCsvSimple(path.join(ROOT, 'results', 'soft_refusal_audit.csv'));
    const audit = new Map(auditRows.map(r => [`${r.tag}|${Number(r.idx)}`, r.audit_class]));
    const overrides = new Set(C4.readCsvSimple(path.join(ROOT, 'results', 'gclean_overrides.csv')).map(r => `${r.tag}|${Number(r.idx)}`));
    // Order matches feature cache: TRAIN_TAGS then VALID_TAGS, each idx 0..23
    const meta = [];
    for (const t of [...TRAIN_TAGS, ...VALID_TAGS]) {
        for (let idx = 0; idx < 24; idx++) {
            const cls = audit.get(`${t}|${idx}`);
            if (!cls) throw new Error(`missing audit label ${t} ${idx}`);
            meta.push({ tag: t, idx, cls, gcleanExcluded: overrides.has(`${t}|${idx}`) });
        }
    }
    return meta;
}
// y arrays aligned to all 360 rows (-1 = excluded from task pool); separate train (0..263) and valid (264..359) slices
function taskLabels(meta, task) {
    const y = meta.map(m => {
        const c = m.cls;
        if (task === 'Ropen') return (c === 'G' || c === 'P' || c === 'S') ? 1 : (c === 'R' ? 0 : -1);
        if (task === 'Ropen_RD') return (c === 'G' || c === 'P' || c === 'S') ? 1 : (c === 'R' || c === 'D' ? 0 : -1);
        if (task === 'GS') return c === 'G' ? 1 : (c === 'S' ? 0 : -1);
        throw new Error('unknown task ' + task);
    });
    return y;
}

function selectLayerByTrainRule(metrics32) {
    // metrics32: [{layer, macro, pooled}] for l=0..31
    const valid = metrics32.filter(r => r.macro !== null && Number.isFinite(r.macro));
    const bestMacro = Math.max(...valid.map(r => r.macro));
    const shortlist = valid.filter(r => bestMacro - r.macro < 0.002);
    shortlist.sort((a, b) => (b.pooled - a.pooled) || (a.layer - b.layer));
    return { layer: shortlist[0].layer, macro: shortlist[0].macro, pooled: shortlist[0].pooled, tieShortlistSize: shortlist.length };
}

module.exports = { REPS, N_DIM, N_LAYERS, N_TRAIN_ROWS, N_VALID_ROWS, N_ALL, CACHE_BIN, buildFeatureCache, loadLabels, taskLabels, selectLayerByTrainRule };