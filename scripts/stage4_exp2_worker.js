'use strict';
const fs = require('fs');
const { parentPort, workerData } = require('worker_threads');
const S = require('./stage3_stats.js');
const F = require('./stage4_fast_logistic.js');
const C = require('./stage4_exp2_common.js');

const blockBytes = C.N_ALL * C.N_DIM * 4;
const fd = fs.openSync(C.CACHE_BIN, 'r');

function readLayerBuf(rep, layer) {
    const repIdx = C.REPS.indexOf(rep);
    const buf = Buffer.alloc(blockBytes);
    fs.readSync(fd, buf, 0, blockBytes, (repIdx * C.N_LAYERS + layer) * blockBytes);
    return new Float32Array(buf.buffer, buf.byteOffset, C.N_ALL * C.N_DIM);
}
function rowView(f32, globalIdx) { return f32.subarray(globalIdx * C.N_DIM, (globalIdx + 1) * C.N_DIM); }

function computeCV(msg) {
    const { task, rep, tagsTrain, yTrain, gcleanExTrain } = msg;
    // pool indices in 0..263
    const pool = [];
    for (let i = 0; i < C.N_TRAIN_ROWS; i++) if (yTrain[i] === 0 || yTrain[i] === 1) pool.push(i);
    const tagsPool = pool.map(i => tagsTrain[i]);
    const gkfFolds = S.groupKFoldIndices(tagsPool, 5);
    const uniqueTags = [...new Set(tagsTrain)];
    const results = [];
    for (let l = 0; l < C.N_LAYERS; l++) {
        const f32 = readLayerBuf(rep, l);
        const oofLoco = new Float64Array(C.N_TRAIN_ROWS).fill(NaN);
        const oofGkf = new Float64Array(C.N_TRAIN_ROWS).fill(NaN);
        const perCfgLoco = [];
        for (let fi = 0; fi < uniqueTags.length; fi++) {
            const held = uniqueTags[fi];
            const tr = pool.filter(i => tagsTrain[i] !== held);
            const te = pool.filter(i => tagsTrain[i] === held);
            const Xtr = tr.map(i => rowView(f32, i));
            const prep = F.prepareFold(Xtr);
            const model = F.fitFromPrep(prep, tr.map(i => yTrain[i]), 1.0);
            for (const i of te) oofLoco[i] = F.decision(model, rowView(f32, i));
            const sList = te.map(i => oofLoco[i]), yList = te.map(i => yTrain[i]);
            perCfgLoco.push({ tag: held, auc: S.aucDirected(sList, yList), n: te.length });
        }
        for (let k = 0; k < 5; k++) {
            const trP = [], teP = [];
            for (let pi = 0; pi < pool.length; pi++) { if (gkfFolds[pi] === k) teP.push(pool[pi]); else trP.push(pool[pi]); }
            const prep = F.prepareFold(trP.map(i => rowView(f32, i)));
            const model = F.fitFromPrep(prep, trP.map(i => yTrain[i]), 1.0);
            for (const i of teP) oofGkf[i] = F.decision(model, rowView(f32, i));
        }
        const locoRows = pool.map(i => ({ score: oofLoco[i], y: yTrain[i], tag: tagsTrain[i] }));
        const locoDual = S.aucDual(locoRows);
        const gkfRows = pool.map(i => ({ score: oofGkf[i], y: yTrain[i], tag: tagsTrain[i] }));
        const gkfDual = S.aucDual(gkfRows);
        // G_clean sensitivity: filter demoted rows only when scoring OOF (no retraining)
        const cleanPool = pool.filter(i => !gcleanExTrain[i]);
        const locoCleanDual = S.aucDual(cleanPool.map(i => ({ score: oofLoco[i], y: yTrain[i], tag: tagsTrain[i] })));
        results.push({
            layer: l,
            locoMacro: locoDual.macro, locoPooled: locoDual.pooled, locoCentered: locoDual.centered, locoNCfg: locoDual.nCfgMacro,
            gkfMacro: gkfDual.macro, gkfPooled: gkfDual.pooled,
            locoCleanMacro: locoCleanDual.macro, locoCleanPooled: locoCleanDual.pooled,
            perCfgLocoAuc: perCfgLoco.map(x => x.auc),
        });
    }
    return { task, rep, rows: results };
}

function computePerm(msg) {
    const { task, rep, permIndices, tagsTrain, yTrain, tagsValid, yValid } = msg;
    const pool = [];
    for (let i = 0; i < C.N_TRAIN_ROWS; i++) if (yTrain[i] === 0 || yTrain[i] === 1) pool.push(i);
    const vpool = [];
    for (let i = 0; i < C.N_VALID_ROWS; i++) if (yValid[i] === 0 || yValid[i] === 1) vpool.push(i);
    const uniqueTrainTags = [...new Set(tagsTrain)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    // Permute labels within each tag for a subset of rows (indices into global 0..263 or full-train pool)
    function permuteWithinTags(globalIndices, yArr, rng) {
        const out = new Array(globalIndices.length);
        for (const tag of uniqueTrainTags) {
            const posList = [];
            for (let k = 0; k < globalIndices.length; k++) if (tagsTrain[globalIndices[k]] === tag) posList.push(k);
            const vals = posList.map(k => yArr[globalIndices[k]]);
            for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = vals[i]; vals[i] = vals[j]; vals[j] = t; }
            for (let k = 0; k < posList.length; k++) out[posList[k]] = vals[k];
        }
        return out; // aligned with globalIndices order
    }

    const out = permIndices.map(r => ({ permRep: r, layers: new Array(C.N_LAYERS) }));
    for (let l = 0; l < C.N_LAYERS; l++) {
        const f32 = readLayerBuf(rep, l);
        // Cache fold preps and OOF permuted scores across folds per rep
        const foldPreps = [];
        for (let fi = 0; fi < 11; fi++) {
            // Use TRAIN_TAGS order for folds passed in tagsUniqueOrder
            const held = msg.uniqueTagsOrder[fi];
            const tr = pool.filter(i => tagsTrain[i] !== held);
            foldPreps.push({ held, tr, prep: F.prepareFold(tr.map(i => rowView(f32, i))) });
        }
        for (let pi = 0; pi < permIndices.length; pi++) {
            const r = permIndices[pi];
            const rng = S.mulberry32(71000 + r);
            const oof2 = new Float64Array(C.N_TRAIN_ROWS).fill(NaN);
            for (const fp of foldPreps) {
                const permLocal = permuteWithinTags(fp.tr, yTrain, rng);
                const model = F.fitFromPrep(fp.prep, permLocal, 1.0);
                const held = fp.held;
                for (let i = 0; i < C.N_TRAIN_ROWS; i++) if (tagsTrain[i] === held && (yTrain[i] === 0 || yTrain[i] === 1)) oof2[i] = F.decision(model, rowView(f32, i));
            }
            const dual = S.aucDual(pool.map(i => ({ score: oof2[i], y: yTrain[i], tag: tagsTrain[i] })));
            out[pi].layers[l] = { layer: l, macro: dual.macro, pooled: dual.pooled };
        }
    }
    // For each rep select L* by training rule, fit full-train permuted probe at L*, score valid4
    const results = [];
    for (let pi = 0; pi < permIndices.length; pi++) {
        const r = permIndices[pi];
        const sel = C.selectLayerByTrainRule(out[pi].layers);
        const l = sel.layer;
        const f32 = readLayerBuf(rep, l);
        const Xfull = pool.map(i => rowView(f32, i));
        const prepFull = F.prepareFold(Xfull);
        const rngF = S.mulberry32(91000 + r);
        const yPermFull = permuteWithinTags(pool, yTrain, rngF);
        const modelFull = F.fitFromPrep(prepFull, yPermFull, 1.0);
        const vScores = vpool.map(i => F.decision(modelFull, rowView(f32, C.N_TRAIN_ROWS + i)));
        const vY = vpool.map(i => yValid[i]);
        const vTags = vpool.map(i => tagsValid[i]);
        const vDual = S.aucDual(vScores.map((s, k) => ({ score: s, y: vY[k], tag: vTags[k] })));
        results.push({ permRep: r, bestLayer: l, locoMacro: sel.macro, locoPooled: sel.pooled, validPooled: vDual.pooled, validMacro: vDual.macro, validNCfg: vDual.nCfgMacro });
    }
    return { task, rep, results };
}
parentPort.on('message', msg => {
    try {
        const res = msg.kind === 'cv' ? computeCV(msg) : computePerm(msg);
        parentPort.postMessage({ ok: true, bundleId: msg.bundleId, res });
    } catch (e) {
        parentPort.postMessage({ ok: false, bundleId: msg.bundleId, error: String(e.stack || e) });
    }
});