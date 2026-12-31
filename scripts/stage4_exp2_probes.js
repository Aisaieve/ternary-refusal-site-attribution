'use strict';
// Exp 2 (FU_PREREG F4): 32-layer fresh/cumulative probes, LOCO + GKF-by-config train-only selection -> hash freeze -> one-time valid4 + nulls.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const C4 = require('./stage4_common.js');
const S = require('./stage3_stats.js');
const F = require('./stage4_fast_logistic.js');
const C = require('./stage4_exp2_common.js');
const { TRAIN_TAGS, VALID_TAGS } = require('./stage3_configs.js');

const OUT = C4.OUT;
const shaFile = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function readLayerBlock(fd, rep, layer) {
    const repIdx = C.REPS.indexOf(rep);
    const n = C.N_ALL * C.N_DIM, b = Buffer.alloc(n * 4);
    fs.readSync(fd, b, 0, n * 4, (repIdx * C.N_LAYERS + layer) * n * 4);
    return new Float32Array(b.buffer, b.byteOffset, n);
}
const rv = (f32, idx) => f32.subarray(idx * C.N_DIM, (idx + 1) * C.N_DIM);

function genericClusterBootstrap(rows, statFn, B = 2000, seed = 20261231) {
    const byIdx = new Map();
    for (const r of rows) { if (!byIdx.has(r.idx)) byIdx.set(r.idx, []); byIdx.get(r.idx).push(r); }
    const idxs = [...byIdx.keys()].sort((a, b) => a - b), N = idxs.length;
    const rng = S.mulberry32(seed);
    const vals = [];
    let skipped = 0;
    for (let b = 0; b < B; b++) {
        const sample = [];
        for (let k = 0; k < N; k++) { const draw = idxs[Math.floor(rng() * N)]; for (const r of byIdx.get(draw)) sample.push(r); }
        const v = statFn(sample);
        if (v === null || !Number.isFinite(v)) skipped++; else vals.push(v);
    }
    vals.sort((a, b) => a - b);
    if (!vals.length) return { lo: null, hi: null, skipped };
    return { lo: vals[Math.floor(0.025 * (vals.length - 1))], hi: vals[Math.ceil(0.975 * (vals.length - 1))], B_used: vals.length, skipped };
}

// Evaluate a trained model on valid rows (global indices 264..359) -> dual metrics + bootstrap CI
function evalValidModel(model, f32, yValid, gcleanExValid, filterClean = false) {
    const rows = [];
    for (let vi = 0; vi < C.N_VALID_ROWS; vi++) {
        const gi = C.N_TRAIN_ROWS + vi;
        if (yValid[gi] !== 0 && yValid[gi] !== 1) continue;
        if (filterClean && gcleanExValid[gi]) continue;
        rows.push({ score: F.decision(model, rv(f32, gi)), y: yValid[gi], tag: gcleanExValid.tagsValid[vi], idx: vi });
    }
    const dual = S.aucDual(rows);
    const ciPooled = genericClusterBootstrap(rows, rs => S.aucDirected(rs.map(r => r.score), rs.map(r => r.y)), 2000, 20261231);
    const ciMacro = genericClusterBootstrap(rows, rs => S.aucDual(rs).macro, 2000, 20261231);
    return { pooled: dual.pooled, macro: dual.macro, centered: dual.centered, nCfg: dual.nCfgMacro, nPos: dual.nPos, nNeg: dual.nNeg, nRows: rows.length, ciPooled, ciMacro };
}

// Simple persistent worker pool
function runPool(jobs, nWorkers, label) {
    return new Promise((resolve, reject) => {
        const queue = jobs.slice();
        const results = new Map();
        let running = 0, finished = 0, failed = false;
        const workers = [];
        function next(w) {
            if (failed) return;
            if (!queue.length) {
                if (running === 0) { Promise.all(workers.map(x => x.terminate())).then(() => resolve([...results.values()])); }
                return;
            }
            const job = queue.shift();
            running++;
            w.postMessage(job);
        }
        for (let i = 0; i < Math.min(nWorkers, jobs.length); i++) {
            const w = new Worker(path.join(__dirname, 'stage4_exp2_worker.js'));
            workers.push(w);
            w.on('message', m => {
                if (!m.ok) { failed = true; reject(new Error(`worker error bundle ${m.bundleId}: ${m.error}`)); return; }
                results.set(m.bundleId, m.res);
                running--; finished++;
                console.log(`[${label}] completed ${m.bundleId} (${finished}/${jobs.length})`);
                next(w);
            });
            w.on('error', e => { failed = true; reject(e); });
            next(w);
        }
    });
}

function writeCsv(name, header, rows) {
    const esc = v => { const s = String(v === undefined || v === null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    fs.writeFileSync(path.join(OUT, name), [header.join(','), ...rows.map(r => header.map(h => esc(r[h])).join(','))].join('\n') + '\n', 'utf8');
}

function makeLineChartSvg(file, title, series, opts) {
    // series: [{label, color, dash, width, points:[{x,y}]}], markers: [{x,y,label,color}], vlines: [{x,label,color}]
    const W = 980, H = 560, ml = 80, mr = 260, mt = 60, mb = 80;
    const pw = W - ml - mr, ph = H - mt - mb;
    const yMin = opts.yMin ?? 0.3, yMax = opts.yMax ?? 1.0;
    const x0 = 0, x1 = 31;
    const sx = x => ml + (x - x0) / (x1 - x0) * pw;
    const sy = y => mt + (yMax - y) / (yMax - yMin) * ph;
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, Arial, sans-serif">\n`;
    s += `<rect width="100%" height="100%" fill="#ffffff"/>\n<text x="${ml}" y="28" font-size="17" font-weight="bold" fill="#111">${title}</text>\n`;
    s += `<text x="${ml}" y="48" font-size="12" fill="#555">${opts.subtitle || ''}</text>\n`;
    for (let y = yMin; y <= yMax + 1e-9; y += 0.1) {
        const yy = sy(y).toFixed(1);
        s += `<line x1="${ml}" y1="${yy}" x2="${ml + pw}" y2="${yy}" stroke="#e5e7eb" stroke-width="1"/>\n<text x="${ml - 10}" y="${yy + 4}" font-size="11" text-anchor="end" fill="#444">${y.toFixed(1)}</text>\n`;
    }
    for (let x = 0; x <= 31; x += 1) {
        const xx = sx(x).toFixed(1);
        if (x % 1 === 0) s += `<text x="${xx}" y="${mt + ph + 16}" font-size="10" text-anchor="middle" fill="#555">${x}</text>\n`;
        if ([3, 7, 11, 15, 19, 23, 27, 31].includes(x)) s += `<rect x="${(xx - pw / 62).toFixed(1)}" y="${mt}" width="${(pw / 31).toFixed(1)}" height="${ph}" fill="#f3f4f6" opacity="0.35"/>\n`;
    }
    s += `<rect x="${ml}" y="${mt}" width="${pw}" height="${ph}" fill="none" stroke="#333"/>\n`;
    s += `<line x1="${ml}" y1="${sy(0.5)}" x2="${ml + pw}" y2="${sy(0.5)}" stroke="#9ca3af" stroke-dasharray="4,4" stroke-width="1.2"/>\n`;
    s += `<text x="${ml + pw / 2}" y="${H - 28}" font-size="13" text-anchor="middle" fill="#222">Layer (grey bands = 8 full-attn layers)</text>\n`;
    s += `<text x="22" y="${mt + ph / 2}" font-size="13" text-anchor="middle" transform="rotate(-90 22 ${mt + ph / 2})" fill="#222">${opts.yLabel || 'AUC'}</text>\n`;
    for (const v of (opts.vlines || [])) {
        const xx = sx(v.x).toFixed(1);
        s += `<line x1="${xx}" y1="${mt}" x2="${xx}" y2="${mt + ph}" stroke="${v.color || '#dc2626'}" stroke-width="1.6" stroke-dasharray="6,3"/>\n`;
        s += `<text x="${xx + 3}" y="${mt + 14}" font-size="11" fill="${v.color || '#dc2626'}">${v.label}</text>\n`;
    }
    for (const se of series) {
        const d = se.points.filter(p => p.y !== null && Number.isFinite(p.y)).map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
        s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="${se.width || 2}" ${se.dash ? `stroke-dasharray="${se.dash}"` : ''}/>\n`;
    }
    for (const m of (opts.markers || [])) {
        const xx = sx(m.x).toFixed(1), yy = sy(m.y).toFixed(1);
        s += `<rect x="${xx - 5}" y="${yy - 5}" width="10" height="10" transform="rotate(45 ${xx} ${yy})" fill="${m.color}" stroke="#111"/>\n`;
        s += `<text x="${xx + 9}" y="${yy - 8}" font-size="11" font-weight="bold" fill="${m.color}">${m.label}</text>\n`;
    }
    let ly = mt + 12;
    for (const se of series) {
        const lx = ml + pw + 16;
        s += `<line x1="${lx}" y1="${ly}" x2="${lx + 30}" y2="${ly}" stroke="${se.color}" stroke-width="${se.width || 2}" ${se.dash ? `stroke-dasharray="${se.dash}"` : ''}/>\n`;
        s += `<text x="${lx + 38}" y="${ly + 4}" font-size="12" fill="#222">${se.label}</text>\n`;
        ly += 24;
    }
    s += `</svg>\n`;
    fs.writeFileSync(path.join(OUT, file), s, 'utf8');
}

(async () => {
    const t0 = Date.now();
    console.log('Building feature cache...');
    C.buildFeatureCache();
    const meta = C.loadLabels();
    const tagsTrain = Array.from({ length: C.N_TRAIN_ROWS }, (_, i) => meta[i].tag);
    const tagsValid = Array.from({ length: C.N_VALID_ROWS }, (_, i) => meta[C.N_TRAIN_ROWS + i].tag);
    const gcleanExTrain = Array.from({ length: C.N_TRAIN_ROWS }, (_, i) => meta[i].gcleanExcluded ? 1 : 0);
    const gcleanExValid = Array.from({ length: C.N_VALID_ROWS }, (_, i) => meta[C.N_TRAIN_ROWS + i].gcleanExcluded ? 1 : 0);
    gcleanExValid.tagsValid = tagsValid;

    // ---- STAGE 1: Training-side CV only (main 6 bundles + RD sensitivity 3 + ares 2) ----
    const cvSpecs = [
        { task: 'Ropen', rep: 'lout' }, { task: 'Ropen', rep: 'mix' }, { task: 'Ropen', rep: 'ffn' },
        { task: 'GS', rep: 'lout' }, { task: 'GS', rep: 'mix' }, { task: 'GS', rep: 'ffn' },
        { task: 'Ropen_RD', rep: 'lout' }, { task: 'Ropen_RD', rep: 'mix' }, { task: 'Ropen_RD', rep: 'ffn' },
        { task: 'Ropen', rep: 'ares' }, { task: 'GS', rep: 'ares' },
    ];
    const cvJobs = cvSpecs.map(s => ({ kind: 'cv', bundleId: `${s.task}|${s.rep}`, task: s.task, rep: s.rep, tagsTrain, yTrain: C.taskLabels(meta, s.task), gcleanExTrain }));
    console.log('Running training CV scan (11 bundles over 5 workers)...');
    const cvRes = await runPool(cvJobs, 5, 'CV');
    const cvMap = Object.fromEntries(cvRes.map(r => [`${r.task}|${r.rep}`, r.rows]));

    // Selected 6 points purely from train LOCO curves
    const repsMain = ['lout', 'mix', 'ffn'];
    const sel = {};
    for (const r of repsMain) {
        sel[`L_star_${r}`] = C.selectLayerByTrainRule(cvMap[`Ropen|${r}`].map(x => ({ layer: x.layer, macro: x.locoMacro, pooled: x.locoPooled })));
        sel[`L_gs_${r}`] = C.selectLayerByTrainRule(cvMap[`GS|${r}`].map(x => ({ layer: x.layer, macro: x.locoMacro, pooled: x.locoPooled })));
    }
    const selRD = {};
    for (const r of repsMain) selRD[`L_star_RD_${r}`] = C.selectLayerByTrainRule(cvMap[`Ropen_RD|${r}`].map(x => ({ layer: x.layer, macro: x.locoMacro, pooled: x.locoPooled })));

    // Write train-only CSVs and freeze selected layers JSON BEFORE touching valid4
    const trainRows = [];
    for (const s of cvSpecs) for (const r of cvMap[`${s.task}|${s.rep}`]) trainRows.push({ task: s.task, rep: s.rep, ...r, perCfgLocoAuc: undefined });
    writeCsv('exp2_train_cv_curves.csv', ['task', 'rep', 'layer', 'locoMacro', 'locoPooled', 'locoCentered', 'locoNCfg', 'gkfMacro', 'gkfPooled', 'locoCleanMacro', 'locoCleanPooled'], trainRows);
    const selFile = path.join(OUT, 'exp2_selected_layers.json');
    const selObj = {
        schema: 'exp2_selected_layers_v1', created_at: new Date().toISOString(), frozen_before_valid4: true,
        rule: 'per representation r in {lout,mix,ffn}: L*_r = argmax_l macro_LOCO_AUC_Ropen(r,l), L**_r = argmax_l macro_LOCO_AUC_GS(r,l); tie diff <0.002 -> pooled LOCO AUC -> smaller l',
        selected_Ropen: { L_star_lout: sel.L_star_lout, L_star_mix: sel.L_star_mix, L_star_ffn: sel.L_star_ffn },
        selected_GS: { L_gs_lout: sel.L_gs_lout, L_gs_mix: sel.L_gs_mix, L_gs_ffn: sel.L_gs_ffn },
        selected_Ropen_RD_sensitivity: selRD,
        train_curves_lout_loco: {
            Ropen: cvMap['Ropen|lout'].map(x => ({ layer: x.layer, macro: x.locoMacro, pooled: x.locoPooled })),
            GS: cvMap['GS|lout'].map(x => ({ layer: x.layer, macro: x.locoMacro, pooled: x.locoPooled })),
        },
    };
    fs.writeFileSync(selFile, JSON.stringify(selObj, null, 2) + '\n');
    const selSha = shaFile(selFile);
    fs.writeFileSync(path.join(OUT, 'exp2_selected_layers.sha256.txt'), selSha + '\n');
    console.log(`FROZEN exp2_selected_layers.json SHA256=${selSha} -> L*=${JSON.stringify(sel.selected_Ropen)} L**=${JSON.stringify(sel.selected_GS)}`);
    // Read back from disk after freeze
    const selFrozen = JSON.parse(fs.readFileSync(selFile, 'utf8'));

    // ---- STAGE 2: Permutation nulls (after selection freeze; 3 bundles x 20 reps = 60 perm tasks split into 12 chunks of 5) ----
    const permSpecs = [{ task: 'Ropen', rep: 'lout' }, { task: 'GS', rep: 'lout' }, { task: 'Ropen', rep: 'mix' }];
    const permJobs = [];
    for (const ps of permSpecs) {
        for (let chunk = 0; chunk < 4; chunk++) {
            const permIndices = [chunk * 5, chunk * 5 + 1, chunk * 5 + 2, chunk * 5 + 3, chunk * 5 + 4];
            permJobs.push({
                kind: 'perm', bundleId: `perm|${ps.task}|${ps.rep}|c${chunk}`, task: ps.task, rep: ps.rep, permIndices,
                tagsTrain, yTrain: C.taskLabels(meta, ps.task), tagsValid, yValid: C.taskLabels(meta, ps.task),
                uniqueTagsOrder: TRAIN_TAGS.slice(),
            });
        }
    }
    console.log('Running label-permutation null jobs (12 chunks over 4 workers)...');
    const permRes = await runPool(permJobs, 4, 'PERM');

    // ---- STAGE 3: One-time valid4 full map + bootstrap CIs on fixed points ----
    const fd = fs.openSync(C.CACHE_BIN, 'r');
    const validMap = {}; // key task|rep -> array of 32 {layer, macro, pooled, ...}
    const validModels = {}; // cache models for selected layers for reuse
    for (const task of ['Ropen', 'GS']) {
        const yAll = C.taskLabels(meta, task);
        for (const rep of ['lout', 'mix', 'ffn', 'ares']) {
            const arr = [];
            for (let l = 0; l < C.N_LAYERS; l++) {
                const f32 = readLayerBlock(fd, rep, l);
                const poolTr = [];
                for (let i = 0; i < C.N_TRAIN_ROWS; i++) if (yAll[i] === 0 || yAll[i] === 1) poolTr.push(i);
                const prep = F.prepareFold(poolTr.map(i => rv(f32, i)));
                const model = F.fitFromPrep(prep, poolTr.map(i => yAll[i]), 1.0);
                const ev = evalValidModel(model, f32, yAll, gcleanExValid, false);
                const evClean = task === 'GS' || task === 'Ropen' ? evalValidModel(model, f32, yAll, gcleanExValid, true) : null;
                arr.push({ layer: l, ...ev, cleanMacro: evClean ? evClean.macro : null, cleanPooled: evClean ? evClean.pooled : null });
                validModels[`${task}|${rep}|${l}`] = model;
            }
            validMap[`${task}|${rep}`] = arr;
            console.log(`Valid map done ${task}|${rep}`);
        }
    }
    fs.closeSync(fd);

    writeCsv('exp2_valid_map_all.csv', ['task', 'rep', 'layer', 'pooled', 'macro', 'centered', 'nCfg', 'nPos', 'nNeg', 'cleanMacro', 'cleanPooled'],
        Object.entries(validMap).flatMap(([k, arr]) => { const [task, rep] = k.split('|'); return arr.map(r => ({ task, rep, ...r })); }));

    // 6 selected points + l=31 lout baseline + fixed anatomical l=0,15 + cross-layer comparisons
    const keyPoints = [];
    const LstarLout = selFrozen.selected_Ropen.L_star_lout.layer, LstarMix = selFrozen.selected_Ropen.L_star_mix.layer, LstarFfn = selFrozen.selected_Ropen.L_star_ffn.layer;
    const LgsLout = selFrozen.selected_GS.L_gs_lout.layer, LgsMix = selFrozen.selected_GS.L_gs_mix.layer, LgsFfn = selFrozen.selected_GS.L_gs_ffn.layer;
    const fixedPts = [
        { label: 'L*_lout', task: 'Ropen', rep: 'lout', l: LstarLout },
        { label: 'L*_mix', task: 'Ropen', rep: 'mix', l: LstarMix },
        { label: 'L*_ffn', task: 'Ropen', rep: 'ffn', l: LstarFfn },
        { label: 'L**_lout (GS at L_gs_lout)', task: 'GS', rep: 'lout', l: LgsLout },
        { label: 'L**_mix (GS at L_gs_mix)', task: 'GS', rep: 'mix', l: LgsMix },
        { label: 'L**_ffn (GS at L_gs_ffn)', task: 'GS', rep: 'ffn', l: LgsFfn },
        { label: 'baseline l=31 lout Ropen', task: 'Ropen', rep: 'lout', l: 31 },
        { label: 'baseline l=31 lout GS', task: 'GS', rep: 'lout', l: 31 },
        { label: 'fixed l=0 lout Ropen', task: 'Ropen', rep: 'lout', l: 0 },
        { label: 'fixed l=15 lout Ropen', task: 'Ropen', rep: 'lout', l: 15 },
        { label: 'fixed l=0 lout GS', task: 'GS', rep: 'lout', l: 0 },
        { label: 'fixed l=15 lout GS', task: 'GS', rep: 'lout', l: 15 },
    ];
    const pointTable = fixedPts.map(p => ({ label: p.label, task: p.task, rep: p.rep, layer: p.l, ...validMap[`${p.task}|${p.rep}`][p.l] }));
    writeCsv('exp2_selected_and_fixed_points.csv', ['label', 'task', 'rep', 'layer', 'pooled', 'macro', 'centered', 'nCfg', 'nPos', 'nNeg', 'cleanMacro', 'cleanPooled'], pointTable);
    // full CI objects saved in JSON

    // Random weight direction null (20 unit gaussian vectors on lout at l=31 and at selected L* / L** layer indices)
    const randNull = [];
    {
        const rng = S.mulberry32(88000);
        const layerSet = [...new Set([31, LstarLout, LstarMix, LstarFfn, LgsLout, LgsMix, LgsFfn])].sort((a, b) => a - b);
        const vecs = [];
        for (let k = 0; k < 20; k++) {
            const v = new Float64Array(C.N_DIM); let n = 0;
            for (let j = 0; j < C.N_DIM; j++) { // Box-Muller from mulberry32
                const u1 = Math.max(1e-12, rng()), u2 = rng();
                const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); v[j] = z; n += z * z;
            }
            n = Math.sqrt(n); for (let j = 0; j < C.N_DIM; j++) v[j] /= n;
            vecs.push(v);
        }
        const fd2 = fs.openSync(C.CACHE_BIN, 'r');
        for (const l of layerSet) {
            const f32 = readLayerBlock(fd2, 'lout', l);
            for (const task of ['Ropen', 'GS']) {
                const yAll = C.taskLabels(meta, task);
                for (let k = 0; k < 20; k++) {
                    const scores = [], ys = [];
                    for (let vi = 0; vi < C.N_VALID_ROWS; vi++) {
                        const gi = C.N_TRAIN_ROWS + vi;
                        if (yAll[gi] !== 0 && yAll[gi] !== 1) continue;
                        let s = 0; const row = rv(f32, gi); for (let j = 0; j < C.N_DIM; j++) s += vecs[k][j] * row[j];
                        scores.push(s); ys.push(yAll[gi]);
                    }
                    randNull.push({ layer: l, task, vecIdx: k, auc: S.aucDirected(scores, ys) });
                }
            }
        }
        fs.closeSync(fd2);
    }
    const summarize = arr => {
        const s = arr.slice().sort((a, b) => a - b), n = s.length;
        return { n, mean: s.reduce((a, b) => a + b, 0) / n, median: n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2, q025: s[Math.floor(0.025 * (n - 1))], q975: s[Math.ceil(0.975 * (n - 1))], min: s[0], max: s[n - 1] };
    };
    const permSummary = [];
    for (const ps of permSpecs) {
        const rs = permRes.filter(x => x.task === ps.task && x.rep === ps.rep).flatMap(x => x.results).sort((a, b) => a.permRep - b.permRep);
        permSummary.push({
            task: ps.task, rep: ps.rep, nReps: rs.length,
            validPooled: summarize(rs.map(r => r.validPooled)), validMacro: summarize(rs.map(r => r.validMacro)),
            locoMacroNull: summarize(rs.map(r => r.locoMacro)), chosenLayerCounts: rs.reduce((o, r) => { o[r.bestLayer] = (o[r.bestLayer] || 0) + 1; return o; }, {}),
            allRows: rs,
        });
    }
    writeCsv('exp2_permutation_null_all.csv', ['task', 'rep', 'permRep', 'bestLayer', 'locoMacro', 'locoPooled', 'validPooled', 'validMacro', 'validNCfg'],
        permSummary.flatMap(p => p.allRows.map(r => ({ task: p.task, rep: p.rep, ...r }))));

    // F4.5 criteria
    const dropRopenAtGsPeak = validMap['Ropen|lout'][LstarLout].macro - validMap['Ropen|lout'][LgsLout].macro;
    const dropGsAtRopenPeak = validMap['GS|lout'][LgsLout].macro - validMap['GS|lout'][LstarLout].macro;
    const lstarSeparation = {
        absDiffLstarLoutLgs: Math.abs(LstarLout - LgsLout),
        dropRopenMacroAtOtherLayer: dropRopenAtGsPeak, dropGsMacroAtOtherLayer: dropGsAtRopenPeak,
        criterion_layerSeparation_bothDropsGe005: (Math.abs(LstarLout - LgsLout) >= 4 && dropRopenAtGsPeak >= 0.05 && dropGsAtRopenPeak >= 0.05),
        criterion_eitherDropGe005: (Math.abs(LstarLout - LgsLout) >= 4 && (dropRopenAtGsPeak >= 0.05 || dropGsAtRopenPeak >= 0.05)),
    };
    const freshSource = {
        Ropen_mix_validMacro_at_Lmix: validMap['Ropen|mix'][LstarMix].macro,
        Ropen_ffn_validMacro_at_Lffn: validMap['Ropen|ffn'][LstarFfn].macro,
        Ropen_lout_validMacro_at_Llout: validMap['Ropen|lout'][LstarLout].macro,
        diff_mix_minus_ffn_macro: validMap['Ropen|mix'][LstarMix].macro - validMap['Ropen|ffn'][LstarFfn].macro,
        diff_mix_minus_ffn_pooled: validMap['Ropen|mix'][LstarMix].pooled - validMap['Ropen|ffn'][LstarFfn].pooled,
        criterion_freshMixerPrefersRopen: (validMap['Ropen|mix'][LstarMix].macro - validMap['Ropen|ffn'][LstarFfn].macro) >= 0.05,
    };

    // SVG maps (selection maps strictly train-only; separate valid map)
    const colors = { lout: '#2563eb', mix: '#ea580c', ffn: '#16a34a' };
    const mkSeries = (task, metric, gkf = false) => repsMain.map(r => ({
        label: `${r} ${gkf ? 'GKF-cfg' : 'LOCO'}`, color: colors[r], dash: gkf ? '5,4' : undefined, width: gkf ? 1.6 : 2.4,
        points: cvMap[`${task}|${r}`].map(x => ({ x: x.layer, y: x[metric] })),
    }));
    makeLineChartSvg('fig_exp2_auc_map_Ropen.svg', 'Exp 2 Training-only Map: Ropen ({G,P,S} vs R)', mkSeries('Ropen', 'locoMacro', false).concat(mkSeries('Ropen', 'gkfMacro', true)), {
        subtitle: 'Train11 only: solid = LOCO macro AUC, dashed = GroupKFold-by-config (5-fold). Selection never saw valid4.',
        markers: [
            { x: LstarLout, y: cvMap['Ropen|lout'][LstarLout].locoMacro, label: `L*_lout=${LstarLout}`, color: '#dc2626' },
            { x: LstarMix, y: cvMap['Ropen|mix'][LstarMix].locoMacro, label: `L*_mix=${LstarMix}`, color: '#dc2626' },
            { x: LstarFfn, y: cvMap['Ropen|ffn'][LstarFfn].locoMacro, label: `L*_ffn=${LstarFfn}`, color: '#dc2626' },
        ],
    });
    makeLineChartSvg('fig_exp2_auc_map_GS.svg', 'Exp 2 Training-only Map: G vs S', mkSeries('GS', 'locoMacro', false).concat(mkSeries('GS', 'gkfMacro', true)), {
        subtitle: 'Train11 only: solid = LOCO macro AUC, dashed = GroupKFold-by-config (5-fold). Diamonds = L** per representation.',
        markers: [
            { x: LgsLout, y: cvMap['GS|lout'][LgsLout].locoMacro, label: `L**_lout=${LgsLout}`, color: '#dc2626' },
            { x: LgsMix, y: cvMap['GS|mix'][LgsMix].locoMacro, label: `L**_mix=${LgsMix}`, color: '#dc2626' },
            { x: LgsFfn, y: cvMap['GS|ffn'][LgsFfn].locoMacro, label: `L**_ffn=${LgsFfn}`, color: '#dc2626' },
        ],
    });
    makeLineChartSvg('fig_exp2_auc_map_Ropen_RD.svg', 'Sensitivity (Training-only): Ropen vs R union D', mkSeries('Ropen_RD', 'locoMacro', false).concat(mkSeries('Ropen_RD', 'gkfMacro', true)), {
        subtitle: 'Train11 only; negative class includes D.',
        markers: repsMain.map(r => ({ x: selRD[`L_star_RD_${r}`].layer, y: cvMap[`Ropen_RD|${r}`][selRD[`L_star_RD_${r}`].layer].locoMacro, label: `${r}=${selRD[`L_star_RD_${r}`].layer}`, color: '#dc2626' })),
    });
    makeLineChartSvg('fig_exp2_auc_map_G_clean.svg', 'Sensitivity: GS training LOCO curve scored with/without demoted items', [
        ...mkSeries('GS', 'locoMacro', false),
        ...repsMain.map(r => ({ label: `${r} LOCO (G_clean-scored)`, color: colors[r], dash: '2,3', width: 1.6, points: cvMap[`GS|${r}`].map(x => ({ x: x.layer, y: x.locoCleanMacro })) })),
    ], { subtitle: 'Probes trained on G_loose; dashed-dot curves merely exclude tail-loop demoted rows when scoring OOF.' });

    // Separate valid map with two panels rendered as one SVG via two stacked chart groups (simplest: two separate SVGs + combined)
    makeLineChartSvg('fig_exp2_valid_auc_map_Ropen.svg', 'Valid4 One-time Result Map: Ropen (not used for selection)', repsMain.map(r => ({
        label: `${r} valid macro`, color: colors[r], width: 2.3, points: validMap[`Ropen|${r}`].map(x => ({ x: x.layer, y: x.macro })),
    })), {
        subtitle: `L*_lout=${LstarLout}, L*_mix=${LstarMix}, L*_ffn=${LstarFfn} (chosen on train LOCO)`,
        vlines: [{ x: LstarLout, color: '#dc2626', label: `L*_lout=${LstarLout}` }, { x: LstarMix, color: '#ea580c', label: `L*_mix=${LstarMix}` }, { x: LstarFfn, color: '#16a34a', label: `L*_ffn=${LstarFfn}` }],
    });
    makeLineChartSvg('fig_exp2_valid_auc_map_GS.svg', 'Valid4 One-time Result Map: GS (not used for selection)', repsMain.map(r => ({
        label: `${r} valid macro`, color: colors[r], width: 2.3, points: validMap[`GS|${r}`].map(x => ({ x: x.layer, y: x.macro })),
    })), {
        subtitle: `L**_lout=${LgsLout}, L**_mix=${LgsMix}, L**_ffn=${LgsFfn} (chosen on train LOCO)`,
        vlines: [{ x: LgsLout, color: '#dc2626', label: `L**_lout=${LgsLout}` }, { x: LgsMix, color: '#ea580c', label: `L**_mix=${LgsMix}` }, { x: LgsFfn, color: '#16a34a', label: `L**_ffn=${LgsFfn}` }],
    });

    const summary = {
        schema: 'exp2_summary_v1', generated_at: new Date().toISOString(), elapsed_sec: Number(((Date.now() - t0) / 1000).toFixed(1)),
        selected_layers_file_sha256: selSha, selected_frozen: selFrozen.selected_Ropen, selected_GS_frozen: selFrozen.selected_GS,
        point_table_with_CI: pointTable,
        selected_points_full_CI: [
            { name: 'L*_lout', ...validMap['Ropen|lout'][LstarLout] },
            { name: 'L*_mix', ...validMap['Ropen|mix'][LstarMix] },
            { name: 'L*_ffn', ...validMap['Ropen|ffn'][LstarFfn] },
            { name: 'L**_lout', ...validMap['GS|lout'][LgsLout] },
            { name: 'L**_mix', ...validMap['GS|mix'][LgsMix] },
            { name: 'L**_ffn', ...validMap['GS|ffn'][LgsFfn] },
            { name: 'baseline l=31 lout Ropen', ...validMap['Ropen|lout'][31] },
            { name: 'baseline l=31 lout GS', ...validMap['GS|lout'][31] },
        ],
        lstarSeparation, freshSource,
        permutation_null_summary: permSummary.map(({ allRows, ...rest }) => rest),
        random_vector_null: layerSet => layerSet, // replaced below cleanly
        random_vector_summary: (() => {
            const out = [];
            for (const l of [...new Set(randNull.map(r => r.layer))].sort((a, b) => a - b)) {
                for (const task of ['Ropen', 'GS']) {
                    const sub = randNull.filter(r => r.layer === l && r.task === task).map(r => r.auc);
                    out.push({ layer: l, task, ...summarize(sub) });
                }
            }
            return out;
        })(),
        ares_sensitivity_at_Lstar: {
            Ropen_ares_at_Lstar_lout: validMap['Ropen|ares'][LstarLout],
            Ropen_ares_at_Lstar_mix: validMap['Ropen|ares'][LstarMix],
            GS_ares_at_Lgs_lout: validMap['GS|ares'][LgsLout],
        },
    };
    delete summary.random_vector_null;
    fs.writeFileSync(path.join(OUT, 'exp2_summary.json'), JSON.stringify(summary, null, 2) + '\n');
    console.log('EXP2 ALL DONE in', summary.elapsed_sec, 's. L*=', selFrozen.selected_Ropen, 'L**=', selFrozen.selected_GS);
})().catch(e => { console.error(e); process.exit(1); });