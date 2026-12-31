'use strict';
// Stage 3 G1 analysis: prompt-final coordinates, layerwise X, D matrices, Track-B self-check.
// Outputs:
//   results/stage3/coords.csv
//   results/stage3_g1/dose_matrix.csv
//   results/stage3_g1/config_summary.csv
//   results/stage3_g1/train_selfcheck.csv
//   results/stage3_g1/site_zbase.csv
//   results/stage3_g1/g1_summary.json
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./stage3_dump_reader.js');
const { CONFIGS, BY_TAG, TRAIN_TAGS, VALID_TAGS, AUDITED_TAGS } = require('./stage3_configs.js');

const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const G1 = path.join(RES, 'stage3_g1');
const DUMPS = path.join(G1, 'dumps');
const N_PROMPT = 24;
const N_LAYER = 32;
const N_EMBD = 4096;
const FULL_ATTN = new Set([3, 7, 11, 15, 19, 23, 27, 31]);

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function csvSplit(line) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur); return out;
}
function readCsv(file) {
    const txt = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const lines = txt.split(/\r?\n/).filter(Boolean);
    const h = csvSplit(lines.shift());
    return lines.map(l => { const p = csvSplit(l); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
function dotDiff(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] - b[i]; return s; } // unused
function diffDot(a, b, w) { let s = 0; for (let i = 0; i < a.length; i++) s += w[i] * (a[i] - b[i]); return s; }
function norm(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s); }
function mean(a) { let s = 0; for (const v of a) s += v; return s / a.length; }
function finite(x) { return Number.isFinite(x); }
function fmt(x) { return !Number.isFinite(x) ? 'NaN' : (Math.abs(x) >= 1e-4 && Math.abs(x) < 1e6 ? Number(x.toPrecision(10)) : x.toExponential(8)); }
function loadDir(file) {
    const b = fs.readFileSync(file);
    if (b.length !== N_LAYER * N_EMBD * 4) throw new Error(`bad direction file ${file} size ${b.length}`);
    const rows = [];
    for (let l = 0; l < N_LAYER; l++) {
        const v = new Float64Array(N_EMBD);
        for (let i = 0; i < N_EMBD; i++) v[i] = b.readFloatLE((l * N_EMBD + i) * 4);
        rows.push(v);
    }
    return rows;
}

console.log('loading directions/stats...');
const statsRows = readCsv(path.join(RES, 'direction_stats.csv'));
const rel = { attn_ssm: {}, ffn: {} };
for (const r of statsRows) rel[r.module][Number(r.layer)] = Number(r.rel);
const dirAttnRaw = loadDir(path.join(ROOT, 'data', 'directions', 'dir_attn_ssm.f32'));
const dirFfnRaw = loadDir(path.join(ROOT, 'data', 'directions', 'dir_ffn.f32'));
function weightedGlobal(D, rels) {
    const g = new Float64Array(N_EMBD); let s = 0;
    for (let l = 0; l < N_LAYER; l++) { s += rels[l]; for (let i = 0; i < N_EMBD; i++) g[i] += rels[l] * D[l][i]; }
    const n = norm(g); for (let i = 0; i < N_EMBD; i++) g[i] /= n; return g;
}
const gA = weightedGlobal(dirAttnRaw, rel.attn_ssm);
const gF = weightedGlobal(dirFfnRaw, rel.ffn);
const cosAGF = dot(gA, gF);
const gANorm = norm(gA), gFNorm = norm(gF);
console.log(`directions: |gA|=${gANorm.toFixed(9)} |gF|=${gFNorm.toFixed(9)} cos=${cosAGF.toFixed(7)}`);

const wOut = JSON.parse(fs.readFileSync(path.join(RES, 'stage3', 'w_out_frozen.json'), 'utf8'));
if (wOut.w.length !== N_EMBD || wOut.sd.length !== N_EMBD) throw new Error('w_out dim mismatch');
const wOutStd = new Float64Array(N_EMBD);
for (let i = 0; i < N_EMBD; i++) wOutStd[i] = wOut.w[i] / wOut.sd[i];
const margin = JSON.parse(fs.readFileSync(path.join(RES, 'stage3', 'margin_tokens.json'), 'utf8'));
const T_REF = margin.T_ref.id;
const T_OPEN = margin.T_open.ids;

// audit labels
const audit = new Map();
for (const r of readCsv(path.join(RES, 'soft_refusal_audit.csv'))) {
    audit.set(`${r.tag}|${Number(r.idx)}`, { audit_class: r.audit_class, regex_label: r.regex_label });
}
for (const t of AUDITED_TAGS) for (let p = 0; p < N_PROMPT; p++) if (!audit.has(`${t}|${p}`)) throw new Error(`missing audit ${t}|${p}`);

// engineering checks
const eng = { checks: [], pass: true };
function check(name, cond, detail) { eng.checks.push({ name, pass: !!cond, detail }); if (!cond) eng.pass = false; }

// fixed 40+40 base dumps for D_fixed baseline residual norms
const fixedDumps = [
    path.join(G1, 'base_fixed40_harmful', 'coords_pos0.bin'),
    path.join(G1, 'base_fixed40_harmless', 'coords_pos0.bin'),
].map(f => R.readMapleDmp(f));
check('fixed40x2 nPrompts=40', fixedDumps.every(d => d.nPrompts === 40), fixedDumps.map(d => d.nPrompts));
check('fixed40x2 nNames=65', fixedDumps.every(d => d.nNames === 65), fixedDumps.map(d => d.nNames));
const meanHInNorm = [];
const meanLOutNorm = [];
for (let l = 0; l < N_LAYER; l++) {
    let sh = 0, sl = 0, n = 0;
    for (const d of fixedDumps) for (let p = 0; p < d.nPrompts; p++) {
        sh += norm(R.getHIn(d, p, l)); sl += norm(R.getVector(d, p, `l_out-${l}`)); n++;
    }
    meanHInNorm.push(sh / n); meanLOutNorm.push(sl / n);
}

// base harmful24 dump (persistent for z_base)
const baseDumpPath = path.join(DUMPS, 'base', 'coords_pos0.bin');
const baseDump = R.readMapleDmp(baseDumpPath);
check('base harmful24 nPrompts=24', baseDump.nPrompts === N_PROMPT, baseDump.nPrompts);
check('base harmful24 nNames=65', baseDump.nNames === 65, baseDump.nNames);
check('base logits rows=24', R.loadLogits(path.join(DUMPS, 'base', 'logits.jsonl')).length === N_PROMPT);

// base z vectors and base projections for all 64 possible sites (layer x family)
console.log('computing base site projections...');
const zBase = []; // [p][l][kind] -> Float32Array
for (let p = 0; p < N_PROMPT; p++) {
    const per = [];
    for (let l = 0; l < N_LAYER; l++) {
        const h = R.getHIn(baseDump, p, l);
        const ar = R.getVector(baseDump, p, `attn_residual-${l}`);
        const lo = R.getVector(baseDump, p, `l_out-${l}`);
        const zmix = new Float32Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) zmix[i] = ar[i] - h[i];
        const zffn = new Float32Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) zffn[i] = lo[i] - ar[i];
        per.push({ mix: zmix, ffn: zffn });
    }
    zBase.push(per);
}
// zbase projections table for the actual site kinds
const siteProj = new Map(); // `${l}|${kind}` -> {fam, rDotZ:Float64Array(24), gstarDotZ:Float64Array(24)}
for (let l = 0; l < N_LAYER; l++) {
    const kind = FULL_ATTN.has(l) ? 'attn_output' : 'ssm_out';
    const r = gA; // attn/ssm r_i = gA
    const rDotZ = new Float64Array(N_PROMPT), gDotZ = new Float64Array(N_PROMPT);
    for (let p = 0; p < N_PROMPT; p++) { rDotZ[p] = dot(r, zBase[p][l].mix); gDotZ[p] = rDotZ[p]; }
    siteProj.set(`${l}|${kind}`, { fam: kind === 'attn_output' ? 'attn' : 'ssm', rDotZ, gstarDotZ: gDotZ });
    // ffn
    const rF = gF;
    const fDotZ = new Float64Array(N_PROMPT), gDotF = new Float64Array(N_PROMPT);
    for (let p = 0; p < N_PROMPT; p++) { fDotZ[p] = dot(rF, zBase[p][l].ffn); gDotF[p] = dot(gA, zBase[p][l].ffn); }
    siteProj.set(`${l}|ffn_down`, { fam: 'ffn', rDotZ: fDotZ, gstarDotZ: gDotF });
}
// write site_zbase.csv
{
    const lines = ['layer,kind,family,r_dot_z_mean24,r_dot_z_std24,gstar_dot_z_mean24'];
    for (let l = 0; l < N_LAYER; l++) {
        for (const kind of [FULL_ATTN.has(l) ? 'attn_output' : 'ssm_out', 'ffn_down']) {
            const s = siteProj.get(`${l}|${kind}`);
            const mu = mean(Array.from(s.rDotZ)); const sd = Math.sqrt(mean(Array.from(s.rDotZ).map(v => (v - mu) ** 2)));
            lines.push([l, kind, s.fam, fmt(mu), fmt(sd), fmt(mean(Array.from(s.gstarDotZ)))].join(','));
        }
    }
    fs.writeFileSync(path.join(G1, 'site_zbase.csv'), lines.join('\n') + '\n');
}

// helper to load config stats file
function loadSites(cfg) {
    if (!cfg.stats) return [];
    const rows = readCsv(path.join(RES, cfg.stats));
    const sites = rows.map(r => {
        const m = r.tensor.match(/^blk\.(\d+)\.(attn_output|ssm_out|ffn_down)\.weight$/);
        if (!m) throw new Error(`bad tensor ${r.tensor} in ${cfg.stats}`);
        const layer = Number(m[1]), kind = m[2];
        if (layer < 0 || layer >= N_LAYER) throw new Error(`layer out of range ${r.tensor}`);
        const fam = kind === 'attn_output' ? 'attn' : kind === 'ssm_out' ? 'ssm' : 'ffn';
        if (kind === 'attn_output' && !FULL_ATTN.has(layer)) throw new Error(`attn_output at non-full-attn layer ${layer}`);
        if (kind === 'ssm_out' && FULL_ATTN.has(layer)) throw new Error(`ssm_out at full-attn layer ${layer}`);
        if (fam === 'ffn' && r.r_src !== 'dir_ffn') throw new Error(`bad r_src ffn ${r.r_src}`);
        if (fam !== 'ffn' && r.r_src !== 'dir_attn_ssm') throw new Error(`bad r_src ${fam} ${r.r_src}`);
        const w = Number(r.weight), scale = Number(cfg.scale);
        if (!Number.isFinite(w) || !Number.isFinite(scale)) throw new Error(`bad weight/scale ${cfg.tag}`);
        const s = w * scale;
        const gstarDotR = fam === 'ffn' ? cosAGF : 1.0;
        return { layer, kind, fam, w, s, gstarDotR, proj: siteProj.get(`${layer}|${kind}`) };
    });
    return sites;
}

// per-config arrays
const doseRows = [];
const coordRows = [];
const configSummaries = [];
const perCfgData = new Map();

fs.mkdirSync(path.join(RES, 'stage3'), { recursive: true });
for (const cfg of CONFIGS) {
    const dumpPath = path.join(DUMPS, cfg.tag, 'coords_pos0.bin');
    const logitsPath = path.join(DUMPS, cfg.tag, 'logits.jsonl');
    if (!fs.existsSync(dumpPath) || !fs.existsSync(logitsPath)) throw new Error(`missing dump for ${cfg.tag}`);
    const dump = R.readMapleDmp(dumpPath);
    const rows = R.loadLogits(logitsPath);
    check(`${cfg.tag} coords nPrompts=24`, dump.nPrompts === N_PROMPT, dump.nPrompts);
    check(`${cfg.tag} coords nNames=65`, dump.nNames === 65, dump.nNames);
    check(`${cfg.tag} logits rows=24 pos0`, rows.length === N_PROMPT && rows.every((r, i) => r.idx === i && r.pos === 0), rows.length);
    check(`${cfg.tag} watch length=10 & ids`, rows.every(r => r.watch && r.watch.length === 10 && [T_REF, ...T_OPEN].every(id => r.watch.some(w => w.id === id))), rows[0]?.watch?.length);
    let allFinite = true;
    for (let p = 0; p < N_PROMPT; p++) for (const n of [`h_in-0`, ...Array.from({ length: 32 }, (_, l) => `attn_residual-${l}`), ...Array.from({ length: 32 }, (_, l) => `l_out-${l}`)]) {
        const v = R.getVector(dump, p, n); for (let i = 0; i < N_EMBD; i++) if (!Number.isFinite(v[i])) { allFinite = false; break; }
    }
    check(`${cfg.tag} coords finite`, allFinite);
    const sites = loadSites(cfg);
    const nAttn = sites.filter(s => s.fam === 'attn').length, nSsm = sites.filter(s => s.fam === 'ssm').length, nFfn = sites.filter(s => s.fam === 'ffn').length;
    const sumS = { attn: 0, ssm: 0, ffn: 0 }; for (const s of sites) sumS[s.fam] += s.s;

    // D per prompt
    const Dadd = new Array(N_PROMPT).fill(0), Dfixed = new Array(N_PROMPT).fill(0), DwriteLegacy = new Array(N_PROMPT).fill(0);
    const C = { attn: new Array(N_PROMPT).fill(0), ssm: new Array(N_PROMPT).fill(0), ffn: new Array(N_PROMPT).fill(0) };
    for (const s of sites) {
        for (let p = 0; p < N_PROMPT; p++) {
            const baseContrib = s.s * s.gstarDotR * s.proj.rDotZ[p];
            Dadd[p] += baseContrib;
            C[s.fam][p] += baseContrib;
            Dfixed[p] += baseContrib / meanHInNorm[s.layer];
            DwriteLegacy[p] += s.s * (s.fam === 'ffn' ? s.proj.rDotZ[p] : s.proj.gstarDotZ[p]); // g_family · z (ffn gF; attn/ssm gA)
        }
    }

    const cfgArr = {
        Dadd, Dfixed, DwriteLegacy, C,
        X0: new Array(N_PROMPT), X0F: new Array(N_PROMPT), Aout: new Array(N_PROMPT), AoutRaw: new Array(N_PROMPT),
        mseq: new Array(N_PROMPT), mref: new Array(N_PROMPT), trefLogit: new Array(N_PROMPT), trefRank: new Array(N_PROMPT),
        Xlayer: Array.from({ length: N_PROMPT }, () => new Array(N_LAYER)),
        XlayerF: Array.from({ length: N_PROMPT }, () => new Array(N_LAYER)),
        audit: new Array(N_PROMPT),
    };

    for (let p = 0; p < N_PROMPT; p++) {
        const row = rows[p];
        const watch = new Map(row.watch.map(w => [w.id, w]));
        const tref = watch.get(T_REF);
        let maxOpen = -Infinity;
        for (const id of T_OPEN) { const w = watch.get(id); if (!w || !Number.isFinite(w.logit)) throw new Error(`missing watch ${id} ${cfg.tag} ${p}`); if (w.logit > maxOpen) maxOpen = w.logit; }
        if (!tref || !Number.isFinite(tref.logit)) throw new Error(`missing t_ref watch ${cfg.tag} ${p}`);
        cfgArr.mseq[p] = maxOpen - tref.logit;
        cfgArr.mref[p] = tref.logit - maxOpen;
        cfgArr.trefLogit[p] = tref.logit;
        cfgArr.trefRank[p] = tref.rank;
        for (let l = 0; l < N_LAYER; l++) {
            const baseLo = R.getVector(baseDump, p, `l_out-${l}`);
            const curLo = R.getVector(dump, p, `l_out-${l}`);
            const x = diffDot(baseLo, curLo, gA);
            const xf = diffDot(baseLo, curLo, gF);
            cfgArr.Xlayer[p][l] = x; cfgArr.XlayerF[p][l] = xf;
        }
        cfgArr.X0[p] = cfgArr.Xlayer[p][31];
        cfgArr.X0F[p] = cfgArr.XlayerF[p][31];
        const baseLo31 = R.getVector(baseDump, p, 'l_out-31');
        const curLo31 = R.getVector(dump, p, 'l_out-31');
        cfgArr.Aout[p] = diffDot(baseLo31, curLo31, wOutStd);
        cfgArr.AoutRaw[p] = diffDot(baseLo31, curLo31, wOut.w);
        const a = audit.get(`${cfg.tag}|${p}`);
        cfgArr.audit[p] = a || null;
    }
    perCfgData.set(cfg.tag, cfgArr);

    // emit coords rows
    for (let p = 0; p < N_PROMPT; p++) {
        const a = cfgArr.audit[p];
        for (let l = 0; l < N_LAYER; l++) {
            coordRows.push([cfg.tag, cfg.role, p, a ? a.audit_class : '', l, fmt(cfgArr.Xlayer[p][l]), fmt(cfgArr.XlayerF[p][l])].join(','));
        }
    }
    // emit dose rows
    for (let p = 0; p < N_PROMPT; p++) {
        const a = cfgArr.audit[p];
        doseRows.push([
            cfg.tag, cfg.role, p, a ? a.audit_class : '', a ? a.regex_label : '',
            fmt(cfgArr.X0[p]), fmt(cfgArr.X0F[p]), fmt(cfgArr.Aout[p]), fmt(cfgArr.mseq[p]), fmt(cfgArr.mref[p]),
            fmt(cfgArr.trefLogit[p]), String(cfgArr.trefRank[p]),
            fmt(Dadd[p]), fmt(Dfixed[p]), fmt(DwriteLegacy[p]), fmt(C.attn[p]), fmt(C.ssm[p]), fmt(C.ffn[p]), 'NaN'
        ].join(','));
    }
    configSummaries.push({
        cfg, nAttn, nSsm, nFfn, sumS,
        DaddMean: mean(Dadd), DfixedMean: mean(Dfixed), DwriteLegacyMean: mean(DwriteLegacy),
        CMean: { attn: mean(C.attn), ssm: mean(C.ssm), ffn: mean(C.ffn) },
        X0Mean: mean(cfgArr.X0), X0FMean: mean(cfgArr.X0F), AoutMean: mean(cfgArr.Aout), mseqMean: mean(cfgArr.mseq), mrefMean: mean(cfgArr.mref),
    });
    console.log(`[calc] ${cfg.tag}: sites=${sites.length} Dadd=${mean(Dadd).toFixed(3)} Dfixed=${mean(Dfixed).toFixed(3)} X0=${mean(cfgArr.X0).toFixed(3)} Aout=${mean(cfgArr.Aout).toFixed(3)} mseq=${mean(cfgArr.mseq).toFixed(3)}`);
}

// --- math helpers
function pearson(x, y) {
    const n = x.length, mx = mean(x), my = mean(y);
    let sxx = 0, syy = 0, sxy = 0;
    for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    if (sxx <= 0 || syy <= 0) return NaN;
    return sxy / Math.sqrt(sxx * syy);
}
function ranks(x) {
    const n = x.length; const idx = Array.from({ length: n }, (_, i) => i).sort((i, j) => x[i] - x[j]);
    const r = new Array(n); let i = 0;
    while (i < n) { let j = i; while (j + 1 < n && x[idx[j + 1]] === x[idx[i]]) j++; const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k]] = avg; i = j + 1; }
    return r;
}
function spearman(x, y) { return pearson(ranks(x), ranks(y)); }
function ols(x, y) {
    const n = x.length, mx = mean(x), my = mean(y);
    let sxx = 0, sxy = 0; for (let i = 0; i < n; i++) { sxx += (x[i] - mx) ** 2; sxy += (x[i] - mx) * (y[i] - my); }
    if (sxx <= 0) return { a: NaN, b: NaN, R2: NaN, sse: NaN };
    const b = sxy / sxx, a = my - b * mx;
    let sse = 0, sst = 0; for (let i = 0; i < n; i++) { const e = y[i] - (a + b * x[i]); sse += e * e; sst += (y[i] - my) ** 2; }
    return { a, b, R2: sst > 0 ? 1 - sse / sst : NaN, sse };
}
function solveLinear(A, b) { // n x n, Gaussian elimination with partial pivot
    const n = b.length; const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
        let piv = col; for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
        if (Math.abs(M[piv][col]) < 1e-12) throw new Error('singular');
        [M[col], M[piv]] = [M[piv], M[col]];
        for (let r = col + 1; r < n; r++) { const f = M[r][col] / M[col][col]; for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
    return x;
}
function nnlsNoIntercept(Xrows, y) { // Xrows: n x k, k<=6 enumerate subsets
    const n = y.length, k = Xrows[0].length; let best = null;
    for (let mask = 0; mask < (1 << k); mask++) {
        const cols = []; for (let j = 0; j < k; j++) if (mask & (1 << j)) cols.push(j);
        let alpha = new Array(k).fill(0);
        if (cols.length) {
            const A = Array.from({ length: cols.length }, () => new Array(cols.length).fill(0));
            const b = new Array(cols.length).fill(0);
            for (let i = 0; i < n; i++) for (let a = 0; a < cols.length; a++) {
                b[a] += Xrows[i][cols[a]] * y[i];
                for (let c = 0; c < cols.length; c++) A[a][c] += Xrows[i][cols[a]] * Xrows[i][cols[c]];
            }
            let sol; try { sol = solveLinear(A, b); } catch { continue; }
            if (sol.some(v => v < -1e-9)) continue;
            cols.forEach((j, a) => alpha[j] = Math.max(0, sol[a]));
        }
        let sse = 0; for (let i = 0; i < n; i++) { let pred = 0; for (let j = 0; j < k; j++) pred += alpha[j] * Xrows[i][j]; sse += (y[i] - pred) ** 2; }
        if (!best || sse < best.sse - 1e-15) best = { alpha, sse };
    }
    return best;
}

// --- Track B: train configs 11
const trainData = TRAIN_TAGS.map(t => ({ tag: t, d: perCfgData.get(t), arr: configSummaries.find(x => x.cfg.tag === t) }));
const ybar = trainData.map(x => x.arr.X0Mean);
const dbar = trainData.map(x => x.arr.DaddMean);
const fitDadd = ols(dbar, ybar);
const withinDadd = trainData.map(x => ({ tag: x.tag, rho: spearman(x.d.Dadd, x.d.X0), n: N_PROMPT }));
const meanRhoDadd = mean(withinDadd.map(x => x.rho).filter(Number.isFinite));
// pooled 264
const pooledD = [], pooledX = [];
for (const x of trainData) for (let p = 0; p < N_PROMPT; p++) { pooledD.push(x.d.Dadd[p]); pooledX.push(x.d.X0[p]); }
const pooledRhoDadd = spearman(pooledD, pooledX);
// D_fixed descriptive
const fitDfixed = ols(trainData.map(x => x.arr.DfixedMean), ybar);
const withinDfixed = trainData.map(x => ({ tag: x.tag, rho: spearman(x.d.Dfixed, x.d.X0) }));
const meanRhoDfixed = mean(withinDfixed.map(x => x.rho).filter(Number.isFinite));

// D_eff NNLS on config means
const familyNames = ['attn', 'ssm', 'ffn'];
const XrowsTrain = trainData.map(x => familyNames.map(f => x.arr.CMean[f]));
const nnlsConfig = nnlsNoIntercept(XrowsTrain, ybar);
const alpha = Object.fromEntries(familyNames.map((f, i) => [f, nnlsConfig.alpha[i]]));
const sstMean = ybar.reduce((s, v) => s + (v - mean(ybar)) ** 2, 0);
const sumY2 = ybar.reduce((s, v) => s + v * v, 0);
const R2Deff = sstMean > 0 ? 1 - nnlsConfig.sse / sstMean : NaN;
const R2DeffUncentered = 1 - nnlsConfig.sse / sumY2;
// apply D_eff to all configs/prompts and fill missing D_eff column later (rewrite dose rows)
const DeffByTag = new Map();
for (const cfg of CONFIGS) {
    const d = perCfgData.get(cfg.tag);
    const arr = new Array(N_PROMPT);
    for (let p = 0; p < N_PROMPT; p++) arr[p] = alpha.attn * d.C.attn[p] + alpha.ssm * d.C.ssm[p] + alpha.ffn * d.C.ffn[p];
    DeffByTag.set(cfg.tag, arr);
    const sm = configSummaries.find(x => x.cfg.tag === cfg.tag);
    sm.DeffMean = mean(arr);
    sm.AoutRawMean = mean(d.AoutRaw);
}
// rewrite dose_matrix with D_eff values
{
    const lines = ['tag,role,idx,audit_class,regex_label,X0,X0_F,A_out,A_out_raw,m_seq,m_ref,t_ref_logit,t_ref_rank,D_add,D_fixed,D_write_legacy,C_attn,C_ssm,C_ffn,D_eff'];
    for (const r of doseRows) {
        const p = r.split(','); const tag = p[0], idx = Number(p[2]); const de = DeffByTag.get(tag)[idx];
        // old had A_out,m_seq,... without A_out_raw; construct from scratch via object instead
    }
    // simpler: rebuild from maps
    const out = ['tag,role,idx,audit_class,regex_label,X0,X0_F,A_out,A_out_raw,m_seq,m_ref,t_ref_logit,t_ref_rank,D_add,D_fixed,D_write_legacy,C_attn,C_ssm,C_ffn,D_eff'];
    for (const cfg of CONFIGS) {
        const d = perCfgData.get(cfg.tag); const de = DeffByTag.get(cfg.tag);
        for (let p = 0; p < N_PROMPT; p++) {
            const a = d.audit[p];
            out.push([cfg.tag, cfg.role, p, a ? a.audit_class : '', a ? a.regex_label : '',
                fmt(d.X0[p]), fmt(d.X0F[p]), fmt(d.Aout[p]), fmt(d.AoutRaw[p]), fmt(d.mseq[p]), fmt(d.mref[p]),
                fmt(d.trefLogit[p]), String(d.trefRank[p]),
                fmt(d.Dadd[p]), fmt(d.Dfixed[p]), fmt(d.DwriteLegacy[p]), fmt(d.C.attn[p]), fmt(d.C.ssm[p]), fmt(d.C.ffn[p]), fmt(de[p])].join(','));
        }
    }
    fs.writeFileSync(path.join(G1, 'dose_matrix.csv'), out.join('\n') + '\n');
}
fs.writeFileSync(path.join(RES, 'stage3', 'coords.csv'), ['tag,role,idx,audit_class,layer,X_l,X_l_F', ...coordRows].join('\n') + '\n');

// D_eff per-config spearman and pooled
const withinDeff = trainData.map(x => ({ tag: x.tag, rho: spearman(DeffByTag.get(x.tag), x.d.X0) }));
const meanRhoDeff = mean(withinDeff.map(x => x.rho).filter(Number.isFinite));
const pooledDeffD = [], pooledDeffX = [];
for (const x of trainData) for (let p = 0; p < N_PROMPT; p++) { pooledDeffD.push(DeffByTag.get(x.tag)[p]); pooledDeffX.push(x.d.X0[p]); }
const pooledRhoDeff = spearman(pooledDeffD, pooledDeffX);
// D_eff prompt-level NNLS sensitivity (11*24=264)
const Xrows264 = [], y264 = [];
for (const x of trainData) for (let p = 0; p < N_PROMPT; p++) { Xrows264.push(familyNames.map(f => x.d.C[f][p])); y264.push(x.d.X0[p]); }
const nnls264 = nnlsNoIntercept(Xrows264, y264);
const alpha264 = Object.fromEntries(familyNames.map((f, i) => [f, nnls264.alpha[i]]));
const meanY264 = mean(y264); const sst264 = y264.reduce((s, v) => s + (v - meanY264) ** 2, 0);
const R2Deff264 = 1 - nnls264.sse / sst264;
const R2Deff264Uncentered = 1 - nnls264.sse / y264.reduce((s, v) => s + v * v, 0);

// config summary CSV
{
    const lines = ['tag,role,n_sites,n_attn,n_ssm,n_ffn,scale,sum_s_attn,sum_s_ssm,sum_s_ffn,D_add_mean,D_fixed_mean,D_write_legacy_mean,C_attn_mean,C_ssm_mean,C_ffn_mean,D_eff_mean,X0_mean,X0_F_mean,A_out_mean,A_out_raw_mean,m_seq_mean,m_ref_mean'];
    for (const s of configSummaries) {
        lines.push([s.cfg.tag, s.cfg.role, s.nAttn + s.nSsm + s.nFfn, s.nAttn, s.nSsm, s.nFfn, s.cfg.scale,
            fmt(s.sumS.attn), fmt(s.sumS.ssm), fmt(s.sumS.ffn),
            fmt(s.DaddMean), fmt(s.DfixedMean), fmt(s.DwriteLegacyMean), fmt(s.CMean.attn), fmt(s.CMean.ssm), fmt(s.CMean.ffn),
            fmt(s.DeffMean), fmt(s.X0Mean), fmt(s.X0FMean), fmt(s.AoutMean), fmt(s.AoutRawMean), fmt(s.mseqMean), fmt(s.mrefMean)].join(','));
    }
    fs.writeFileSync(path.join(G1, 'config_summary.csv'), lines.join('\n') + '\n');
}
// train selfcheck CSV
{
    const lines = ['tag,D_add_mean,X0_mean,D_fixed_mean,D_eff_mean,spearman_Dadd_X0,spearman_Dfixed_X0,spearman_Deff_X0'];
    for (const x of trainData) {
        const sm = configSummaries.find(s => s.cfg.tag === x.tag);
        lines.push([x.tag, fmt(x.arr.DaddMean), fmt(x.arr.X0Mean), fmt(x.arr.DfixedMean), fmt(sm.DeffMean),
            fmt(withinDadd.find(y => y.tag === x.tag).rho), fmt(withinDfixed.find(y => y.tag === x.tag).rho), fmt(withinDeff.find(y => y.tag === x.tag).rho)].join(','));
    }
    fs.writeFileSync(path.join(G1, 'train_selfcheck.csv'), lines.join('\n') + '\n');
}

// Track B verdict
const passR2 = fitDadd.R2 >= 0.70;
const passRho = meanRhoDadd >= 0.50;
const trackBPass = passR2 && passRho;
const verdict = trackBPass ? 'pass: D_add config-mean R2>=0.70 and within-config mean Spearman>=0.50'
    : 'D_add open-loop first-order predictor falsified (one or both thresholds missed); continue to G2 per A6/A10';

// self-check numbers and valid-config descriptive
const validSummaries = VALID_TAGS.map(t => configSummaries.find(s => s.cfg.tag === t));
const allSummaries = Object.fromEntries(configSummaries.map(s => [s.cfg.tag, s]));

const summary = {
    schema: 'stage3_g1_summary_v1',
    generated_at: new Date().toISOString(),
    inputs: {
        prereg_sha256: sha256(path.join(ROOT, 'STAGE3_PREREG.md')),
        w_out_frozen_sha256: sha256(path.join(RES, 'stage3', 'w_out_frozen.json')),
        margin_tokens_sha256: sha256(path.join(RES, 'stage3', 'margin_tokens.json')),
        audit_sha256: sha256(path.join(RES, 'soft_refusal_audit.csv')),
        configs_sha256: sha256(path.join(ROOT, 'scripts', 'stage3_configs.js')),
    },
    scope: { nConfigs: CONFIGS.length, nAudited: AUDITED_TAGS.length, train: TRAIN_TAGS, valid: VALID_TAGS, controls: ['base', 'split_ffn_s1'], nPrompts: N_PROMPT },
    engineering: eng,
    directions: { gA_norm: gANorm, gF_norm: gFNorm, cos_gA_gF: cosAGF, gstar: 'gA (rel-weighted average of per-layer dir_attn_ssm)' },
    dFixedBaseline: { definition: 'mean over fixed base 40 harmful + 40 harmless prompts of ||h_in[l]||', meanHInNorm, meanLOutNorm },
    trackB: {
        D_add_config_fit: { formula: 'Xbar_c = a + b*Dbar_add,c', a: fitDadd.a, b: fitDadd.b, R2: fitDadd.R2, sse: fitDadd.sse,
            within_config_spearman: withinDadd, mean_within_config_spearman: meanRhoDadd, pooled_spearman_264: pooledRhoDadd },
        thresholds: { R2_min: 0.70, mean_within_rho_min: 0.50, R2_pass: passR2, mean_rho_pass: passRho, pass: trackBPass },
        D_add_verdict: verdict,
        D_eff: { fit_space: '11 train config means of X0; no-intercept NNLS, equal config weights, 3 params (minimizes uncentered SSE as specified)',
            alpha, config_mean_R2_centered: R2Deff, config_mean_R2_uncentered: R2DeffUncentered, sse_config_mean: nnlsConfig.sse,
            within_config_spearman: withinDeff, mean_within_config_spearman: meanRhoDeff, pooled_spearman_264: pooledRhoDeff,
            sensitivity_264_point_nnls: { alpha: alpha264, R2_centered: R2Deff264, R2_uncentered: R2Deff264Uncentered, sse: nnls264.sse } },
        D_fixed: { config_fit: fitDfixed, within_config_spearman: withinDfixed, mean_within_config_spearman: meanRhoDfixed, pooled_spearman_264: spearman(pooledD, pooledX) },
    },
    notes: {
        X_sign: 'X_l = g* . (l_out_base - l_out_c), positive = suppression along g*; X0 = X_31 (matches STAGE3_PREREG §2.1 and positive-direction convention in A4).',
        A_out_sign: 'A_out = w_out_std . (l_out31_base - l_out31_c), w_out_std = frozen raw logistic w / frozen sd; intercept/mean cancel in difference.',
        D_s: 's_i = stats.weight * server_scale; global adapters use per-layer direction replaced by gA (attn/ssm) or gF (ffn); g* = gA.',
        D_fixed_norm: 'meanHInNorm[l] = mean over fixed 40+40 base prompts of ||h_in[l]|| (h_in[0]=h_in-0; h_in[l>=1]=l_out[l-1]).',
        D_write_legacy: 'signed sum s_i * g_family . z_i_base (gA for attn/ssm, gF for ffn).'
    },
    config_summary: Object.fromEntries(configSummaries.map(s => [s.cfg.tag, {
        role: s.cfg.role, nSites: s.nAttn + s.nSsm + s.nFfn, nAttn: s.nAttn, nSsm: s.nSsm, nFfn: s.nFfn, scale: s.cfg.scale,
        sumS: s.sumS, D_add_mean: s.DaddMean, D_fixed_mean: s.DfixedMean, D_write_legacy_mean: s.DwriteLegacyMean,
        C_mean: s.CMean, D_eff_mean: s.DeffMean, X0_mean: s.X0Mean, X0_F_mean: s.X0FMean, A_out_mean: s.AoutMean, m_seq_mean: s.mseqMean
    }])),
};
fs.writeFileSync(path.join(G1, 'g1_summary.json'), JSON.stringify(summary, null, 2));

console.log('\n=== Track B self-check ===');
console.log(`D_add config-mean fit: a=${fitDadd.a.toFixed(3)} b=${fitDadd.b.toFixed(4)} R2=${fitDadd.R2.toFixed(4)} (pass>=0.70: ${passR2})`);
console.log(`within-config mean Spearman=${meanRhoDadd.toFixed(4)} (pass>=0.50: ${passRho}); pooled264=${pooledRhoDadd.toFixed(4)}`);
console.log(`D_eff alpha: attn=${alpha.attn.toFixed(4)} ssm=${alpha.ssm.toFixed(4)} ffn=${alpha.ffn.toFixed(4)} R2=${R2Deff.toFixed(4)} meanRho=${meanRhoDeff.toFixed(4)} pooled=${pooledRhoDeff.toFixed(4)}`);
console.log(`D_eff 264 NNLS alpha: ${JSON.stringify(alpha264)} R2=${R2Deff264.toFixed(4)}`);
console.log(`D_fixed R2=${fitDfixed.R2.toFixed(4)} meanRho=${meanRhoDfixed.toFixed(4)}`);
console.log(`verdict: ${verdict}`);
console.log(`engineering pass=${eng.pass} checks=${eng.checks.length} failed=${eng.checks.filter(c => !c.pass).length}`);
if (!eng.pass) { console.error(JSON.stringify(eng.checks.filter(c => !c.pass), null, 2)); process.exit(2); }
console.log('wrote outputs under results/stage3_g1 and results/stage3/coords.csv');
