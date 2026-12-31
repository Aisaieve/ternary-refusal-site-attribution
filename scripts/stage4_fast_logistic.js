'use strict';
// Fast Newton L2 logistic solver mathematically identical to stage3_stats.js fitStandardLogistic (C=1.0).
// Optimizations only: precomputed fold Gram matrix K (cacheable across label permutations) + contiguous row-major dot products.
function solveLinear(Aflat, rhs, n) {
    // Gaussian elimination with partial pivoting, in-place on copy of Aflat (n*n row-major), b (n)
    const b = Float64Array.from(rhs);
    for (let col = 0; col < n; col++) {
        let piv = col, best = Math.abs(Aflat[col * n + col]);
        for (let r = col + 1; r < n; r++) { const v = Math.abs(Aflat[r * n + col]); if (v > best) { best = v; piv = r; } }
        if (!(best > 1e-14)) return null;
        if (piv !== col) {
            for (let c = col; c < n; c++) { const tmp = Aflat[col * n + c]; Aflat[col * n + c] = Aflat[piv * n + c]; Aflat[piv * n + c] = tmp; }
            const tb = b[col]; b[col] = b[piv]; b[piv] = tb;
        }
        const diag = Aflat[col * n + col];
        for (let r = col + 1; r < n; r++) {
            const fac = Aflat[r * n + col] / diag;
            if (fac === 0) continue;
            Aflat[r * n + col] = 0;
            for (let c = col + 1; c < n; c++) Aflat[r * n + c] -= fac * Aflat[col * n + c];
            b[r] -= fac * b[col];
        }
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
        let s = b[i];
        const base = i * n;
        for (let c = i + 1; c < n; c++) s -= Aflat[base + c] * x[c];
        x[i] = s / Aflat[base + i];
    }
    return x;
}

const sigmoid = x => x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
const softplus = x => x > 30 ? x : Math.log1p(Math.exp(x));

// X: array of Float64Array/Array (length n, each length p). Standardization computed ONLY on X.
function prepareFold(X, pDim) {
    const n = X.length, p = pDim || X[0].length;
    const mean = new Float64Array(p), sd = new Float64Array(p);
    for (let i = 0; i < n; i++) { const row = X[i]; for (let j = 0; j < p; j++) mean[j] += row[j]; }
    for (let j = 0; j < p; j++) mean[j] /= n;
    for (let i = 0; i < n; i++) { const row = X[i]; for (let j = 0; j < p; j++) { const d = row[j] - mean[j]; sd[j] += d * d; } }
    for (let j = 0; j < p; j++) { sd[j] = Math.sqrt(sd[j] / n); if (!(sd[j] > 1e-10)) sd[j] = 1.0; }
    const Z = new Array(n);
    for (let i = 0; i < n; i++) { const row = X[i], z = new Float64Array(p); for (let j = 0; j < p; j++) z[j] = (row[j] - mean[j]) / sd[j]; Z[i] = z; }
    const K = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
        const zi = Z[i];
        for (let k = i; k < n; k++) {
            const zk = Z[k];
            let s = 0; for (let j = 0; j < p; j++) s += zi[j] * zk[j];
            K[i * n + k] = s; K[k * n + i] = s;
        }
    }
    return { n, p, mean, sd, Z, K };
}

// Fit using cached prep from prepareFold; returns {w, intercept, mean, sd, objective}.
function fitFromPrep(prep, y, C = 1.0) {
    const { n, p, mean, sd, Z, K } = prep;
    const lambda = 1.0 / C;
    const a = new Float64Array(n);
    let b = 0.0;
    const tmpKa = new Float64Array(n);
    function objective(av, bv) {
        let val = 0;
        for (let i = 0; i < n; i++) { let f = bv; const off = i * n; for (let j = 0; j < n; j++) f += K[off + j] * av[j]; val += softplus(f) - y[i] * f; }
        // quad = a^T K a (symmetric)
        for (let i = 0; i < n; i++) { const off = i * n; let s = 0; for (let j = 0; j < n; j++) s += K[off + j] * av[j]; tmpKa[i] = s; }
        let quad = 0; for (let i = 0; i < n; i++) quad += av[i] * tmpKa[i];
        return val + 0.5 * lambda * quad;
    }
    let lastObj = objective(a, b);
    let lastIter = 0;
    const H = new Float64Array((n + 1) * (n + 1));
    const BT = new Float64Array(n * n); // BT[c*n+j] = wgt[j]*K[j,c]
    const diffY = new Float64Array(n);
    for (let iter = 0; iter < 100; iter++) {
        const prob = new Float64Array(n), wgt = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            const off = i * n; let s = b;
            for (let j = 0; j < n; j++) s += K[off + j] * a[j];
            const pr = sigmoid(s); prob[i] = pr; wgt[i] = pr * (1 - pr); diffY[i] = pr - y[i];
        }
        const g = new Float64Array(n + 1);
        // g[i] = (K*(p-y))_i + lambda*(K*a)_i; g[n] = sum (p-y)
        for (let i = 0; i < n; i++) {
            const off = i * n; let kp = 0, ka = 0;
            for (let j = 0; j < n; j++) { const kij = K[off + j]; kp += kij * diffY[j]; ka += kij * a[j]; }
            g[i] = kp + lambda * ka;
            g[n] += diffY[i];
        }
        // BT[c*n+j] = wgt[j]*K[j*n+c] (contiguous over j)
        for (let j = 0; j < n; j++) { const wj = wgt[j], offj = j * n; for (let c = 0; c < n; c++) BT[c * n + j] = wj * K[offj + c]; }
        H.fill(0);
        for (let i = 0; i < n; i++) {
            const hi = i * (n + 1), ki = i * n;
            for (let c = 0; c < n; c++) {
                const btc = c * n; let s = 0;
                for (let j = 0; j < n; j++) s += K[ki + j] * BT[btc + j];
                H[hi + c] = s + lambda * K[ki + c];
            }
            let kb = 0; for (let j = 0; j < n; j++) kb += K[ki + j] * wgt[j];
            H[hi + n] = kb; H[n * (n + 1) + i] = kb;
        }
        let sw = 0; for (let j = 0; j < n; j++) sw += wgt[j];
        H[n * (n + 1) + n] = sw;
        const negG = Array.from(g, v => -v);
        let delta = solveLinear(H, negG, n + 1);
        if (!delta) {
            for (let i = 0; i <= n; i++) H[i * (n + 1) + i] += 1e-8;
            delta = solveLinear(H, negG, n + 1);
        }
        if (!delta) break;
        const aNew = Float64Array.from(a);
        for (let i = 0; i < n; i++) aNew[i] += delta[i];
        const bNew = b + delta[n];
        const newObj = objective(aNew, bNew);
        let stepSq = 0; for (let i = 0; i <= n; i++) stepSq += delta[i] * delta[i];
        const stepNorm = Math.sqrt(stepSq);
        // Directional derivative (Armijo sufficient decrease): for Newton direction H*d = -g, g^T d < 0
        let gDotD = 0; for (let i = 0; i <= n; i++) gDotD += g[i] * delta[i];
        if (gDotD > 0) gDotD = -stepNorm * stepNorm; // fallback norm bound
        let t = 1.0, ok = false;
        for (let bt = 0; bt < 24; bt++) {
            const aTry = new Float64Array(n);
            for (let i = 0; i < n; i++) aTry[i] = a[i] + t * delta[i];
            const o = objective(aTry, b + t * delta[n]);
            if (o <= lastObj + 1e-4 * t * gDotD) { a.set(aTry); b = b + t * delta[n]; lastObj = o; ok = true; break; }
            t *= 0.5;
        }
        if (!ok) break;
        if (t * stepNorm < 1e-7) { lastIter = iter + 1; break; }
        lastIter = iter + 1;
    }
    const w = new Float64Array(p);
    for (let i = 0; i < n; i++) {
        const ai = a[i]; if (ai === 0) continue;
        const zi = Z[i]; for (let k = 0; k < p; k++) w[k] += ai * zi[k];
    }
    return { w, intercept: b, mean, sd, C, objective: lastObj, iterations: lastIter };
}
// Primal Newton solver for low-dimensional designs (p << n). The dual formulation below
// becomes rank-deficient when p is tiny (e.g. p=1 with n≈300), so use this path for small p.
function fitPrimal(X, y, C = 1.0) {
    const n = X.length, p = X[0].length;
    const mean = new Float64Array(p), sd = new Float64Array(p);
    for (let j = 0; j < p; j++) {
        let s = 0; for (let i = 0; i < n; i++) s += X[i][j];
        mean[j] = s / n;
        let v = 0; for (let i = 0; i < n; i++) { const d = X[i][j] - mean[j]; v += d * d; }
        sd[j] = Math.sqrt(v / n); if (!(sd[j] > 1e-10)) sd[j] = 1.0;
    }
    const Z = new Array(n);
    for (let i = 0; i < n; i++) {
        const z = new Float64Array(p);
        for (let j = 0; j < p; j++) z[j] = (X[i][j] - mean[j]) / sd[j];
        Z[i] = z;
    }
    const lambda = 1.0 / C;
    const w = new Float64Array(p);
    let b = 0.0;
    const objective = (wv, bv) => {
        let val = 0.0;
        for (let i = 0; i < n; i++) {
            let s = bv; const zi = Z[i];
            for (let j = 0; j < p; j++) s += zi[j] * wv[j];
            val += softplus(s) - y[i] * s;
        }
        for (let j = 0; j < p; j++) val += 0.5 * lambda * wv[j] * wv[j];
        return val;
    };
    let lastObj = objective(w, b), lastIter = 0;
    const dim = p + 1;
    const H = new Float64Array(dim * dim), g = new Float64Array(dim);
    for (let iter = 0; iter < 100; iter++) {
        g.fill(0); H.fill(0);
        for (let i = 0; i < n; i++) {
            const zi = Z[i]; let s = b;
            for (let j = 0; j < p; j++) s += zi[j] * w[j];
            const pr = sigmoid(s), d = pr - y[i], wt = pr * (1 - pr);
            for (let j = 0; j < p; j++) {
                g[j] += zi[j] * d;
                const hjBase = j * dim;
                for (let k = 0; k < p; k++) H[hjBase + k] += wt * zi[j] * zi[k];
                H[hjBase + p] += wt * zi[j];
                H[p * dim + j] += wt * zi[j];
            }
            g[p] += d;
            H[p * dim + p] += wt;
        }
        for (let j = 0; j < p; j++) { g[j] += lambda * w[j]; H[j * dim + j] += lambda; }
        const negG = new Float64Array(dim); for (let j = 0; j < dim; j++) negG[j] = -g[j];
        let delta = solveLinear(H, negG, dim);
        if (!delta) {
            for (let j = 0; j < dim; j++) H[j * dim + j] += 1e-8;
            delta = solveLinear(H, negG, dim);
        }
        if (!delta) break;
        let gDotD = 0; for (let j = 0; j < dim; j++) gDotD += g[j] * delta[j];
        if (!(gDotD < 0)) gDotD = -1e-12;
        let stepNorm = 0; for (let j = 0; j < dim; j++) stepNorm += delta[j] * delta[j];
        stepNorm = Math.sqrt(stepNorm);
        const wNew = new Float64Array(w);
        let t = 1.0, ok = false;
        for (let bt = 0; bt < 30; bt++) {
            for (let j = 0; j < p; j++) wNew[j] = w[j] + t * delta[j];
            const bNew = b + t * delta[p];
            const o = objective(wNew, bNew);
            if (o <= lastObj + 1e-4 * t * gDotD) { w.set(wNew); b = bNew; lastObj = o; ok = true; break; }
            t *= 0.5;
        }
        if (!ok) break;
        lastIter = iter + 1;
        if (t * stepNorm < 1e-8) break;
    }
    return { w: Float64Array.from(w), intercept: b, mean, sd, C, objective: lastObj, iterations: lastIter };
}

function fit(X, y, C = 1.0, pDim) {
    const p = pDim || X[0].length;
    if (p <= 64) return fitPrimal(X, y, C);
    return fitFromPrep(prepareFold(X, p), y, C);
}
function decision(m, row) { let s = m.intercept; for (let j = 0; j < row.length; j++) s += m.w[j] * ((row[j] - m.mean[j]) / m.sd[j]); return s; }

module.exports = { prepareFold, fitFromPrep, fit, fitPrimal, decision, solveLinear };

if (require.main === module) {
    const S = require('./stage3_stats.js');
    const rng = S.mulberry32(12345);
    const X = [], y = [];
    for (let i = 0; i < 180; i++) { const v = new Float64Array(4096); for (let j = 0; j < 4096; j++) v[j] = rng() * 2 - 1; v[5] += i < 90 ? 1.5 : -1.5; X.push(v); y.push(i < 90 ? 1 : 0); }
    const mSlow = S.fitStandardLogistic(X, y, 1.0);
    const t1 = Date.now();
    const mFast = fit(X, y, 1.0);
    const dtFast = Date.now() - t1;
    const t0 = Date.now(); S.fitStandardLogistic(X, y, 1.0); const dtSlow = Date.now() - t0;
    let maxWDiff = 0, maxW = 0, maxD = 0;
    for (let j = 0; j < 4096; j++) { maxWDiff = Math.max(maxWDiff, Math.abs(mFast.w[j] - mSlow.w[j])); maxW = Math.max(maxW, Math.abs(mSlow.w[j])); }
    for (const row of X) maxD = Math.max(maxD, Math.abs(decision(mFast, row) - S.logisticDecision(mSlow, row)));
    console.log(JSON.stringify({ dtSlow_ms: dtSlow, dtFast_ms: dtFast, iterations: mFast.iterations, maxW, maxWDiff, interceptDiff: Math.abs(mFast.intercept - mSlow.intercept), maxDecisionDiff: maxD, objDiff: Math.abs(mFast.objective - mSlow.objective) }));
    if (maxWDiff > 1e-5 || Math.abs(mFast.intercept - mSlow.intercept) > 1e-5) { console.error('EQUIVALENCE FAIL'); process.exit(1); }
}