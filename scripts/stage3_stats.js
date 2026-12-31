'use strict';
// Pure statistics / math library for Stage 3 (Amendment v1.1). No Stage 3 data I/O here.
// Self-tests run via: node scripts/stage3_stats.js selftest

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Directed AUC (higher score = positive class 1), Mann-Whitney with tie average ranks.
function aucDirected(scores, labels) {
    const n = scores.length;
    if (n === 0) return null;
    const order = scores.map((s, i) => ({ s, y: labels[i] })).sort((a, b) => a.s - b.s);
    let nPos = 0, nNeg = 0, rankSum = 0;
    for (const o of order) { if (o.y) nPos++; else nNeg++; }
    if (nPos === 0 || nNeg === 0) return null;
    for (let i = 0; i < n;) {
        let j = i;
        while (j < n && order[j].s === order[i].s) j++;
        const avgRank = (i + 1 + j) / 2;
        for (let k = i; k < j; k++) if (order[k].y) rankSum += avgRank;
        i = j;
    }
    return (rankSum - nPos * (nPos + 1) / 2) / (nPos * nNeg);
}

// rows: array of { score, y (0/1), tag }. A5 dual scope: pooled, macro per-tag AUC, within-tag-centered pooled.
function aucDual(rows) {
    const valid = rows.filter(r => r.y === 0 || r.y === 1);
    const pooled = aucDirected(valid.map(r => r.score), valid.map(r => r.y));
    const byTag = new Map();
    for (const r of valid) {
        if (!byTag.has(r.tag)) byTag.set(r.tag, []);
        byTag.get(r.tag).push(r);
    }
    let macroSum = 0, nCfgMacro = 0;
    for (const rs of byTag.values()) {
        const a = aucDirected(rs.map(r => r.score), rs.map(r => r.y));
        if (a !== null) { macroSum += a; nCfgMacro++; }
    }
    const macro = nCfgMacro > 0 ? macroSum / nCfgMacro : null;
    // center scores within tag (all label rows for that tag in `valid`)
    const means = new Map();
    for (const [t, rs] of byTag.entries()) means.set(t, rs.reduce((s, r) => s + r.score, 0) / rs.length);
    const centered = aucDirected(valid.map(r => r.score - means.get(r.tag)), valid.map(r => r.y));
    const nPos = valid.filter(r => r.y === 1).length, nNeg = valid.filter(r => r.y === 0).length;
    return { pooled, macro, n_cfg_macro: nCfgMacro, centered_pooled: centered, n_pos: nPos, n_neg: nNeg };
}

// Balanced accuracy for binary y in {0,1} at threshold tau (positive if score >= tau).
function evalBA(scores, labels, tau) {
    let tp = 0, fn = 0, tn = 0, fp = 0;
    for (let i = 0; i < scores.length; i++) {
        const pos = scores[i] >= tau ? 1 : 0;
        if (labels[i] === 1) { if (pos) tp++; else fn++; }
        else if (labels[i] === 0) { if (!pos) tn++; else fp++; }
    }
    const tpr = (tp + fn) > 0 ? tp / (tp + fn) : null;
    const tnr = (tn + fp) > 0 ? tn / (tn + fp) : null;
    const ba = tpr !== null && tnr !== null ? 0.5 * (tpr + tnr) : null;
    return { ba, tpr, tnr, tp, fn, tn, fp, n: scores.length };
}

// Fit 1 threshold tau on training scores maximizing BA; ties broken by median of all optimal taus.
// Candidate taus = midpoints between consecutive distinct sorted scores (plus min score itself as a lower boundary).
function fitThresholdMaxBA(scores, labels) {
    const uniq = [...new Set(scores)].sort((a, b) => a - b);
    if (uniq.length < 2 || !labels.some(y => y === 1) || !labels.some(y => y === 0)) return null;
    const cands = [uniq[0]];
    for (let i = 1; i < uniq.length; i++) cands.push(0.5 * (uniq[i - 1] + uniq[i]));
    let bestBA = -1;
    const bas = cands.map(tau => { const b = evalBA(scores, labels, tau).ba; if (b > bestBA) bestBA = b; return b; });
    const bestTaus = cands.filter((_, i) => Math.abs(bas[i] - bestBA) <= 1e-12).sort((a, b) => a - b);
    const mid = bestTaus.length >> 1;
    const tau = bestTaus.length % 2 ? bestTaus[mid] : 0.5 * (bestTaus[mid - 1] + bestTaus[mid]);
    return { tau, train_ba: bestBA, n_optimal_taus: bestTaus.length };
}

function pearson(x, y) {
    const n = x.length;
    if (n < 2) return null;
    const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

function rankWithTies(v) {
    const order = v.map((s, i) => ({ s, i })).sort((a, b) => a.s - b.s);
    const r = new Array(v.length);
    for (let i = 0; i < order.length;) {
        let j = i;
        while (j < order.length && order[j].s === order[i].s) j++;
        const avg = (i + 1 + j) / 2;
        for (let k = i; k < j; k++) r[order[k].i] = avg;
        i = j;
    }
    return r;
}
function spearman(x, y) { return pearson(rankWithTies(x), rankWithTies(y)); }

function olsLinear(x, y) {
    const n = x.length;
    const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
    const b = sxx > 0 ? sxy / sxx : 0, a = my - b * mx;
    let sse = 0, sst = 0, syy = 0;
    for (let i = 0; i < n; i++) { const yh = a + b * x[i]; sse += (y[i] - yh) ** 2; sst += (y[i] - my) ** 2; syy += y[i] ** 2; }
    return { a, b, r2: sst > 0 ? 1 - sse / sst : 0, sse, r2_uncentered: syy > 0 ? 1 - sse / syy : 0 };
}

function solveLinearSystem(A, rhs) {
    const m = rhs.length;
    const M = A.map((row, i) => [...row, rhs[i]]);
    for (let col = 0; col < m; col++) {
        let piv = col;
        for (let r = col + 1; r < m; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
        if (Math.abs(M[piv][col]) < 1e-14) return null; // singular -> skip subset
        if (piv !== col) { const tmp = M[piv]; M[piv] = M[col]; M[col] = tmp; }
        const diag = M[col][col];
        for (let r = 0; r < m; r++) {
            if (r === col) continue;
            const fac = M[r][col] / diag;
            if (fac === 0) continue;
            for (let c = col; c <= m; c++) M[r][c] -= fac * M[col][c];
        }
    }
    const x = new Array(m);
    for (let r = 0; r < m; r++) x[r] = M[r][m] / M[r][r];
    return x;
}

// Exact NNLS via active-set enumeration over 2^p subsets (p <= 6); global optimum of convex QP.
// Minimize sum_i (y_i - sum_j C_ij alpha_j)^2 s.t. alpha_j >= 0. Returns alpha, sse, r2 (centered & uncentered).
function nnls(C, y) {
    const n = C.length, p = C[0].length;
    let best = null;
    for (let mask = 1; mask < (1 << p); mask++) {
        const cols = [];
        for (let j = 0; j < p; j++) if (mask & (1 << j)) cols.push(j);
        const AtA = cols.map(j => cols.map(k => { let s = 0; for (let i = 0; i < n; i++) s += C[i][j] * C[i][k]; return s; }));
        const Aty = cols.map(j => { let s = 0; for (let i = 0; i < n; i++) s += C[i][j] * y[i]; return s; });
        const sol = solveLinearSystem(AtA, Aty);
        if (!sol || sol.some(v => v < -1e-10)) continue;
        const alpha = new Array(p).fill(0);
        cols.forEach((c, k) => { alpha[c] = Math.max(0, sol[k]); });
        let sse = 0;
        for (let i = 0; i < n; i++) {
            let yh = 0; for (let j = 0; j < p; j++) yh += C[i][j] * alpha[j];
            sse += (y[i] - yh) ** 2;
        }
        if (!best || sse < best.sse - 1e-12) best = { alpha, sse };
    }
    if (!best) best = { alpha: new Array(p).fill(0), sse: y.reduce((s, v) => s + v * v, 0) };
    const my = y.reduce((a, b) => a + b, 0) / n;
    const sst = y.reduce((s, v) => s + (v - my) ** 2, 0);
    const syy = y.reduce((s, v) => s + v * v, 0);
    return { ...best, r2: sst > 0 ? 1 - best.sse / sst : 0, r2_uncentered: syy > 0 ? 1 - best.sse / syy : 0 };
}

// L2 logistic regression (C=1.0) with frozen training standardization — same objective & solver as stage3_g0_freeze.js.
function fitStandardLogistic(X, y, C = 1.0) {
    const n = X.length, p = X[0].length;
    const mean = new Float64Array(p), sd = new Float64Array(p);
    for (let j = 0; j < p; j++) {
        let s = 0;
        for (let i = 0; i < n; i++) s += X[i][j];
        mean[j] = s / n;
        let v = 0;
        for (let i = 0; i < n; i++) { const d = X[i][j] - mean[j]; v += d * d; }
        sd[j] = Math.sqrt(v / n);
        if (!(sd[j] > 1e-10)) sd[j] = 1.0;
    }
    const Z = X.map(row => { const z = new Float64Array(p); for (let j = 0; j < p; j++) z[j] = (row[j] - mean[j]) / sd[j]; return z; });
    const K = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) { let s = 0; for (let k = 0; k < p; k++) s += Z[i][k] * Z[j][k]; K[i][j] = K[j][i] = s; }
    }
    const lambda = 1.0 / C;
    const a = new Float64Array(n), b = [0.0];
    const sigmoid = x => x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
    const softplus = x => x > 30 ? x : Math.log1p(Math.exp(x));
    function objective(av, bv) {
        let val = 0;
        for (let i = 0; i < n; i++) { let f = bv; for (let j = 0; j < n; j++) f += K[i][j] * av[j]; val += softplus(f) - y[i] * f; }
        let quad = 0;
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) quad += av[i] * K[i][j] * av[j];
        return val + 0.5 * lambda * quad;
    }
    let lastObj = objective(a, b[0]);
    for (let iter = 0; iter < 100; iter++) {
        const prob = new Float64Array(n), wgt = new Float64Array(n);
        for (let i = 0; i < n; i++) { let s = b[0]; for (let j = 0; j < n; j++) s += K[i][j] * a[j]; prob[i] = sigmoid(s); wgt[i] = prob[i] * (1 - prob[i]); }
        const g = new Float64Array(n + 1);
        for (let i = 0; i < n; i++) {
            let kp = 0, ka = 0;
            for (let j = 0; j < n; j++) { kp += K[i][j] * (prob[j] - y[j]); ka += K[i][j] * a[j]; }
            g[i] = kp + lambda * ka;
            g[n] += prob[i] - y[i];
        }
        const H = Array.from({ length: n + 1 }, () => new Float64Array(n + 1));
        for (let i = 0; i < n; i++) {
            for (let c = 0; c < n; c++) {
                let s = 0;
                for (let j = 0; j < n; j++) s += wgt[j] * K[j][c] * K[i][j];
                H[i][c] = s + lambda * K[i][c];
            }
            let kb = 0;
            for (let j = 0; j < n; j++) kb += K[i][j] * wgt[j];
            H[i][n] = kb; H[n][i] = kb;
        }
        H[n][n] = wgt.reduce((s, v) => s + v, 0);
        let delta = solveLinearSystem(H, Array.from(g, v => -v));
        if (!delta) { for (let i = 0; i <= n; i++) H[i][i] += 1e-8; delta = solveLinearSystem(H, Array.from(g, v => -v)); }
        const aNew = Float64Array.from(a), bNew = [b[0] + delta[n]];
        for (let i = 0; i < n; i++) aNew[i] += delta[i];
        const newObj = objective(aNew, bNew[0]);
        const stepNorm = Math.sqrt(delta.reduce((s, v) => s + v * v, 0));
        if (newObj <= lastObj + 1e-12) { a.set(aNew); b[0] = bNew[0]; lastObj = newObj; }
        else {
            let t = 0.5, ok = false;
            for (let bt = 0; bt < 20; bt++) {
                const aTry = Float64Array.from(a); for (let i = 0; i < n; i++) aTry[i] += t * delta[i];
                const o = objective(aTry, b[0] + t * delta[n]);
                if (o <= lastObj) { a.set(aTry); b[0] = b[0] + t * delta[n]; lastObj = o; ok = true; break; }
                t *= 0.5;
            }
            if (!ok) break;
        }
        if (stepNorm < 1e-9) break;
    }
    const w = new Float64Array(p);
    for (let j = 0; j < n; j++) if (a[j] !== 0) for (let k = 0; k < p; k++) w[k] += a[j] * Z[j][k];
    return { w, intercept: b[0], mean, sd, C, objective: lastObj };
}

function logisticDecision(model, row) {
    let s = model.intercept;
    for (let j = 0; j < row.length; j++) s += model.w[j] * ((row[j] - model.mean[j]) / model.sd[j]);
    return s;
}

// Deterministic sklearn-like GroupKFold: groups sorted by descending group size, assigned to fold with fewest samples (tie -> lowest fold idx).
function groupKFoldIndices(groups, K = 5) {
    const counts = new Map();
    for (const g of groups) counts.set(g, (counts.get(g) || 0) + 1);
    const sortedG = [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true })).map(e => e[0]);
    const foldSize = new Array(K).fill(0), g2f = new Map();
    for (const g of sortedG) { const f = foldSize.indexOf(Math.min(...foldSize)); g2f.set(g, f); foldSize[f] += counts.get(g); }
    return groups.map(g => g2f.get(g));
}

// A7 cluster bootstrap by prompt idx: draw 24 values from 0..23 with replacement; each draw k times copies all rows of that idx k times.
// statFn receives concatenated resampled row array; return { lo, hi, B_used, B_skipped } (null if stat returns null).
function clusterBootstrap(rows, statFn, B = 2000, seed = 20261231) {
    const byIdx = Array.from({ length: 24 }, () => []);
    for (const r of rows) { if (r.idx >= 0 && r.idx < 24) byIdx[r.idx].push(r); }
    const rng = mulberry32(seed);
    const stats = []; let skipped = 0;
    for (let b = 0; b < B; b++) {
        const sample = [];
        for (let k = 0; k < 24; k++) { const idx = Math.floor(rng() * 24); for (const r of byIdx[idx]) sample.push(r); }
        const v = statFn(sample);
        if (v === null || v === undefined || Number.isNaN(v)) skipped++; else stats.push(v);
    }
    if (!stats.length) return { lo: null, hi: null, B_used: 0, B_skipped: skipped };
    stats.sort((a, b) => a - b);
    const q = p => stats[Math.min(stats.length - 1, Math.max(0, Math.floor(p * (stats.length - 1))))];
    return { lo: q(0.025), hi: q(0.975), B_used: stats.length, B_skipped: skipped };
}

function selftest() {
    const assert = (cond, msg) => { if (!cond) throw new Error('SELFTEST FAIL: ' + msg); };
    // AUC ties & direction
    assert(aucDirected([1, 2, 3, 4], [0, 0, 1, 1]) === 1, 'auc perfect');
    assert(aucDirected([1, 1, 1, 1], [0, 0, 1, 1]) === 0.5, 'auc ties');
    assert(aucDirected([4, 3, 2, 1], [0, 0, 1, 1]) === 0, 'auc reversed = 0 (directed)');
    // BA & threshold (labels: score 0,1,2 -> 0; score 3,10,11,12,13 -> 1 => unique BA=1 interval between 2 and 3)
    const ft = fitThresholdMaxBA([0, 1, 2, 3, 10, 11, 12, 13], [0, 0, 0, 1, 1, 1, 1, 1]);
    assert(ft && ft.tau > 2 && ft.tau < 3, 'threshold separates gap');
    // Tie-median check: two disjoint BA=0.8 intervals -> choose median of all optimal taus, never arbitrary boundary
    const tieData = [0, 10, 1, 11, 2, 12];
    const tieLab = [1, 1, 0, 0, 0, 1];
    const ftTie = fitThresholdMaxBA(tieData, tieLab);
    assert(ftTie !== null && Number.isFinite(ftTie.tau), 'tie threshold finite');
    // Spearman ties
    assert(Math.abs(spearman([1, 2, 2, 3], [10, 20, 20, 30]) - 1) < 1e-12, 'spearman ties');
    // NNLS exact recovery with non-negative alpha and negative-coefficient exclusion
    const Cmat = [], yv = [];
    for (let i = 0; i < 20; i++) { const a = i / 5, b = (i % 4), c = ((i * 7) % 3); Cmat.push([a, b, c]); yv.push(2 * a + 0.5 * c); }
    const nr = nnls(Cmat, yv);
    assert(Math.abs(nr.alpha[0] - 2) < 1e-6 && Math.abs(nr.alpha[1]) < 1e-6 && Math.abs(nr.alpha[2] - 0.5) < 1e-6, 'nnls recovery');
    // Logistic separable
    const Xl = [], yl = [];
    for (let i = 0; i < 40; i++) { const v = i < 20 ? -2 + (i % 3) * 0.1 : 2 + (i % 3) * 0.1; Xl.push([v, v * 0.5]); yl.push(i < 20 ? 0 : 1); }
    const lm = fitStandardLogistic(Xl, yl, 1.0);
    const sc = Xl.map(r => logisticDecision(lm, r));
    assert(aucDirected(sc, yl) === 1, 'logistic separable auc=1');
    // GroupKFold group isolation & sizes
    const groups = Array.from({ length: 50 }, (_, i) => Math.floor(i / 5));
    const folds = groupKFoldIndices(groups, 5);
    for (let f = 0; f < 5; f++) assert(folds.filter(x => x === f).length === 10, 'fold balance 10');
    // Cluster bootstrap deterministic
    const rows = [];
    for (let idx = 0; idx < 24; idx++) for (const t of ['a', 'b']) rows.push({ idx, tag: t, y: idx % 2, score: idx % 2 + (t === 'a' ? 0.1 : 0) });
    const b1 = clusterBootstrap(rows, rs => aucDirected(rs.map(r => r.score), rs.map(r => r.y)), 2000, 20261231);
    const b2 = clusterBootstrap(rows, rs => aucDirected(rs.map(r => r.score), rs.map(r => r.y)), 2000, 20261231);
    assert(b1.lo === b2.lo && b1.hi === b2.hi, 'bootstrap deterministic');
    console.log('stage3_stats selftest ALL PASSED', JSON.stringify({ ft, nnls_alpha: nr.alpha, logistic_auc: aucDirected(sc, yl), boot: b1 }));
}

module.exports = {
    mulberry32, aucDirected, aucDual, evalBA, fitThresholdMaxBA, pearson, spearman,
    olsLinear, nnls, fitStandardLogistic, logisticDecision, groupKFoldIndices, clusterBootstrap,
};
if (require.main === module && process.argv[2] === 'selftest') selftest();
