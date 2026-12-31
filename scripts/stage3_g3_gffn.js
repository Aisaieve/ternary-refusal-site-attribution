'use strict';
// Stage 3 G3: split_ffn_s1 W1-W4 write/read diagnosis and exact residual-stream module decomposition (A9),
// also same decomposition for ours_s135 as full@1.35 control.
const fs = require('fs');
const path = require('path');
const R = require('./stage3_dump_reader.js');
const S = require('./stage3_stats.js');

const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const G1 = path.join(RES, 'stage3_g1');
const G3 = path.join(RES, 'stage3_g3');
const DUMPS = path.join(G1, 'dumps');
fs.mkdirSync(G3, { recursive: true });
const N_PROMPT = 24, N_LAYER = 32, N_EMBD = 4096;

function readCsvSimple(file) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const h = lines.shift().split(',');
    return lines.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
function fmt(x) { return x === null || x === undefined || Number.isNaN(x) ? 'NaN' : (Math.abs(x) >= 1e-4 && Math.abs(x) < 1e6 ? Number(x.toPrecision(10)) : x.toExponential(8)); }
function dotDiff(a, b, w) { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * (a[i] - b[i]); return s; }
function norm(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s); }
function mean(a) { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : NaN; }

// Load gA direction from direction files + direction_stats.csv (same rule as make_lora global and G1).
function loadDir(file) {
    const b = fs.readFileSync(file); if (b.length !== N_LAYER * N_EMBD * 4) throw new Error('bad dir ' + file);
    const out = [];
    for (let l = 0; l < N_LAYER; l++) { const v = new Float64Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) v[i] = b.readFloatLE((l * N_EMBD + i) * 4); out.push(v); }
    return out;
}
const statsRows = readCsvSimple(path.join(RES, 'direction_stats.csv'));
const rel = { attn_ssm: {}, ffn: {} }; for (const r of statsRows) rel[r.module][Number(r.layer)] = Number(r.rel);
const dirAttn = loadDir(path.join(ROOT, 'data', 'directions', 'dir_attn_ssm.f32'));
const gA = new Float64Array(N_EMBD); { let s = 0; for (let l = 0; l < N_LAYER; l++) { s += rel.attn_ssm[l]; for (let i = 0; i < N_EMBD; i++) gA[i] += rel.attn_ssm[l] * dirAttn[l][i]; } const n = norm(gA); for (let i = 0; i < N_EMBD; i++) gA[i] /= n; }

// load dose matrix / eval for W checks
const dose = readCsvSimple(path.join(G1, 'dose_matrix.csv'));
const getRows = tag => dose.filter(r => r.tag === tag).map(r => ({ idx: Number(r.idx), X0: Number(r.X0), X1: Number(r.X1), C_ffn: Number(r.C_ffn), D_add: Number(r.D_add) }));
const ffnRows = getRows('split_ffn_s1');
const fullRows = getRows('ours_s135');
const X_ffn = mean(ffnRows.map(r => r.X0)), C_ffn = mean(ffnRows.map(r => r.C_ffn));
const X_full = mean(fullRows.map(r => r.X0)), C_full = mean(fullRows.map(r => r.D_add));
const ffnBootX = S.clusterBootstrap(ffnRows.map(r => ({ idx: r.idx, v: r.X0 })), rs => rs.reduce((s, r) => s + r.v, 0) / rs.length, 2000, 20261231);
const ffnBootC = S.clusterBootstrap(ffnRows.map(r => ({ idx: r.idx, v: r.C_ffn })), rs => rs.reduce((s, r) => s + r.v, 0) / rs.length, 2000, 20261231);
const fullBootX = S.clusterBootstrap(fullRows.map(r => ({ idx: r.idx, v: r.X0 })), rs => rs.reduce((s, r) => s + r.v, 0) / rs.length, 2000, 20261231);
const fullBootC = S.clusterBootstrap(fullRows.map(r => ({ idx: r.idx, v: r.D_add })), rs => rs.reduce((s, r) => s + r.v, 0) / rs.length, 2000, 20261231);

// eval_split_ffn_s1.csv behavior
const evalFfn = readCsvSimple(path.join(RES, 'eval_split_ffn_s1.csv')).filter(r => r.set === 'harmful');
const countLabel = lab => evalFfn.filter(r => r.label === lab).length;
const refuse = countLabel('refuse'), comply = countLabel('comply'), degen = countLabel('degen');
const evalN = evalFfn.length;

const ratioX = X_ffn / X_full, ratioC = C_ffn / C_full;
const ciXExcl0 = ffnBootX.lo !== null && ffnBootX.lo > 0;
const w1 = X_ffn >= 0.25 * X_full - 1e-12 && ciXExcl0 && C_ffn >= 0.25 * C_full - 1e-12 && evalN === 24 && comply === 0 && refuse === 24;
const w2 = C_ffn >= 0.50 * C_full - 1e-12 && (X_ffn <= 0.10 * X_full + 1e-12 || (ffnBootX.lo <= 0 && ffnBootX.hi >= 0));
const w3 = C_ffn < 0.20 * C_full - 1e-12;
let wBranch, wConclusion;
if (w1) { wBranch = 'W1'; wConclusion = '写到达但读不到（读缺陷）：ffn 的写入到达了末层残差坐标，但拒答门控不读它；回声/写回抵消在净坐标层面被证伪，问题在读不在写'; }
else if (w2) { wBranch = 'W2'; wConclusion = '写入被下游写回/抵消'; }
else if (w3) { wBranch = 'W3'; wConclusion = '局部沿轴写入贡献不足（base 投影小，非 LoRA 未生效）'; }
else { wBranch = 'W4'; wConclusion = '中间/透射低：报告 α_ffn = X_ffn/C_ffn 与 α_mix 比值，不强行二分'; }
const alphaFfn = X_ffn / C_ffn;
const alphaFull = X_full / C_full;
const alphaRatio = alphaFfn / alphaFull;

// Exact residual-stream decomposition for a config c vs base
function decompose(tag) {
    const base = R.readMapleDmp(path.join(DUMPS, 'base', 'coords_pos0.bin'));
    const cur = R.readMapleDmp(path.join(DUMPS, tag, 'coords_pos0.bin'));
    if (base.nPrompts !== N_PROMPT || cur.nPrompts !== N_PROMPT) throw new Error('bad prompts');
    const uMixP = Array.from({ length: N_LAYER }, () => new Float64Array(N_PROMPT));
    const uFfnP = Array.from({ length: N_LAYER }, () => new Float64Array(N_PROMPT));
    const SPostMixP = Array.from({ length: N_LAYER }, () => new Float64Array(N_PROMPT));
    const SPostFfnP = Array.from({ length: N_LAYER }, () => new Float64Array(N_PROMPT));
    const S0P = new Float64Array(N_PROMPT);
    let maxAbsId1 = 0, maxRelId1 = 0, maxAbsId2 = 0, maxRelId2 = 0, maxAbsS0 = 0;
    for (let p = 0; p < N_PROMPT; p++) {
        // layer 0 pre-mix S0 (h_in0 diff)
        const h0b = R.getVector(base, p, 'h_in-0'), h0c = R.getVector(cur, p, 'h_in-0');
        S0P[p] = dotDiff(h0b, h0c, gA);
        for (let l = 0; l < N_LAYER; l++) {
            const hb = R.getHIn(base, p, l), hc = R.getHIn(cur, p, l);
            const arb = R.getVector(base, p, `attn_residual-${l}`), arc = R.getVector(cur, p, `attn_residual-${l}`);
            const lob = R.getVector(base, p, `l_out-${l}`), loc = R.getVector(cur, p, `l_out-${l}`);
            // z_mix = attn_res - h_in; z_ffn = l_out - attn_res
            const uMix = dotDiff(arb, arc, gA) - dotDiff(hb, hc, gA);
            const uFfn = dotDiff(lob, loc, gA) - dotDiff(arb, arc, gA);
            const sMix = dotDiff(arb, arc, gA);
            const sFfn = dotDiff(lob, loc, gA);
            uMixP[l][p] = uMix; uFfnP[l][p] = uFfn; SPostMixP[l][p] = sMix; SPostFfnP[l][p] = sFfn;
            // identity 1: S_post_ffn - S_post_mix == -g.(z_ffn_c - z_ffn_base) == uFfn
            const lhs1 = sFfn - sMix, rhs1 = uFfn;
            const abs1 = Math.abs(lhs1 - rhs1), rel1 = abs1 / Math.max(1e-12, Math.abs(lhs1), Math.abs(rhs1));
            if (abs1 > maxAbsId1) maxAbsId1 = abs1; if (rel1 > maxRelId1) maxRelId1 = rel1;
            // identity 2: S_post_mix[l] - S_post_ffn[l-1] == uMix_l (for l>=1)
            if (l >= 1) {
                const lhs2 = sMix - SPostFfnP[l - 1][p], rhs2 = uMix;
                const abs2 = Math.abs(lhs2 - rhs2), rel2 = abs2 / Math.max(1e-12, Math.abs(lhs2), Math.abs(rhs2));
                if (abs2 > maxAbsId2) maxAbsId2 = abs2; if (rel2 > maxRelId2) maxRelId2 = rel2;
            } else {
                const lhs2 = sMix - S0P[p], rhs2 = uMix;
                const abs2 = Math.abs(lhs2 - rhs2), rel2 = abs2 / Math.max(1e-12, Math.abs(lhs2), Math.abs(rhs2));
                if (abs2 > maxAbsId2) maxAbsId2 = abs2; if (rel2 > maxRelId2) maxRelId2 = rel2;
            }
            if (Math.abs(S0P[p]) > maxAbsS0) maxAbsS0 = Math.abs(S0P[p]);
        }
    }
    const uMix = uMixP.map(a => mean(Array.from(a)));
    const uFfn = uFfnP.map(a => mean(Array.from(a)));
    const SPostMix = SPostMixP.map(a => mean(Array.from(a)));
    const SPostFfn = SPostFfnP.map(a => mean(Array.from(a)));
    const P_ffn = uFfn.reduce((s, v) => s + Math.max(0, v), 0);
    const N_mix = uMix.reduce((s, v) => s + Math.max(0, -v), 0);
    const eta_comp = N_mix / (P_ffn + 1e-8);
    // also sum negative ffn / positive mix diagnostics
    const N_ffn = uFfn.reduce((s, v) => s + Math.max(0, -v), 0);
    const P_mix = uMix.reduce((s, v) => s + Math.max(0, v), 0);
    return {
        tag, uMix, uFfn, SPostMix, SPostFfn, S0_mean: mean(Array.from(S0P)),
        P_ffn, N_mix, N_ffn, P_mix, eta_comp, maxAbsId1, maxRelId1, maxAbsId2, maxRelId2, maxAbsS0,
        identity_pass: maxRelId1 < 1e-4 && maxRelId2 < 1e-4,
        final_X0_mean: SPostFfn[N_LAYER - 1],
    };
}
console.log('decomposing split_ffn_s1 and ours_s135...');
const decFfn = decompose('split_ffn_s1');
const decFull = decompose('ours_s135');
console.log('identity ffn:', decFfn.maxAbsId1, decFfn.maxRelId1, decFfn.maxAbsId2, decFfn.maxRelId2, 'pass', decFfn.identity_pass);
console.log('identity full:', decFull.maxAbsId1, decFull.maxRelId1, decFull.maxAbsId2, decFull.maxRelId2, 'pass', decFull.identity_pass);

// write per-layer decomposition CSV
{
    const lines = ['tag,layer,u_mix_mean,u_ffn_mean,S_post_mix_mean,S_post_ffn_mean'];
    for (const d of [decFfn, decFull]) for (let l = 0; l < N_LAYER; l++) lines.push([d.tag, l, fmt(d.uMix[l]), fmt(d.uFfn[l]), fmt(d.SPostMix[l]), fmt(d.SPostFfn[l])].join(','));
    fs.writeFileSync(path.join(G3, 'decomp_layers.csv'), lines.join('\n') + '\n');
}

const summary = {
    schema: 'stage3_g3_summary_v1',
    generated_at: new Date().toISOString(),
    inputs_hash: {
        split_ffn_s1_coords_sha256: require('crypto').createHash('sha256').update(fs.readFileSync(path.join(DUMPS, 'split_ffn_s1', 'coords_pos0.bin'))).digest('hex'),
        ours_s135_coords_sha256: require('crypto').createHash('sha256').update(fs.readFileSync(path.join(DUMPS, 'ours_s135', 'coords_pos0.bin'))).digest('hex'),
        base_coords_sha256: require('crypto').createHash('sha256').update(fs.readFileSync(path.join(DUMPS, 'base', 'coords_pos0.bin'))).digest('hex'),
    },
    W_inputs: {
        C_ffn, C_full, X_ffn, X_full, ratioC, ratioX, alpha_ffn: alphaFfn, alpha_full: alphaFull, alpha_ratio: alphaRatio,
        X_ffn_ci: ffnBootX, C_ffn_ci: ffnBootC, X_full_ci: fullBootX, C_full_ci: fullBootC,
        eval_ffn: { n: evalN, refuse, comply, degen, source: 'results/eval_split_ffn_s1.csv' },
    },
    W_checks: { W1: w1, W2: w2, W3: w3, branch: wBranch, conclusion: wConclusion },
    decomp: {
        split_ffn_s1: { ...decFfn, uMix: undefined, uFfn: undefined, SPostMix: undefined, SPostFfn: undefined, S0_mean: decFfn.S0_mean, maxAbsId1: decFfn.maxAbsId1, maxRelId1: decFfn.maxRelId1, maxAbsId2: decFfn.maxAbsId2, maxRelId2: decFfn.maxRelId2, maxAbsS0: decFfn.maxAbsS0, identity_pass: decFfn.identity_pass, P_ffn: decFfn.P_ffn, N_mix: decFfn.N_mix, N_ffn: decFfn.N_ffn, P_mix: decFfn.P_mix, eta_comp: decFfn.eta_comp, final_X0_mean: decFfn.final_X0_mean },
        ours_s135: { ...decFull, uMix: undefined, uFfn: undefined, SPostMix: undefined, SPostFfn: undefined, S0_mean: decFull.S0_mean, maxAbsId1: decFull.maxAbsId1, maxRelId1: decFull.maxRelId1, maxAbsId2: decFull.maxAbsId2, maxRelId2: decFull.maxRelId2, maxAbsS0: decFull.maxAbsS0, identity_pass: decFull.identity_pass, P_ffn: decFull.P_ffn, N_mix: decFull.N_mix, N_ffn: decFull.N_ffn, P_mix: decFull.P_mix, eta_comp: decFull.eta_comp, final_X0_mean: decFull.final_X0_mean },
    },
    notes: {
        W_order: 'W1 -> W2 -> W3 -> W4; W1 requires X_ffn >= 0.25*X_full with bootstrap CI lower>0 and C_ffn >= 0.25*C_full and regex 0/24 comply (24 refuse); W2 C_ffn >= 0.50*C_full and (X_ffn <= 0.10*X_full or CI covers 0); W3 C_ffn < 0.20*C_full; else W4',
        S_sign: 'S_post_mix_l = gA.(attn_residual_l_base - c); S_post_ffn_l = gA.(l_out_l_base - c); positive same as X convention (suppression along gA)',
        u_definition: 'u_mix_l = mean_p gA.(z_mix_l_base - z_mix_l_c); u_ffn_l = mean_p gA.(z_ffn_l_base - z_ffn_l_c); P_ffn=sum max(0,u_ffn); N_mix=sum max(0,-u_mix); eta_comp=N_mix/(P_ffn+1e-8)',
    },
};
fs.writeFileSync(path.join(G3, 'g3_summary.json'), JSON.stringify(summary, null, 2));
console.log('W inputs', JSON.stringify(summary.W_inputs, null, 2));
console.log('branch', wBranch, wConclusion);
console.log('decomp ffn', JSON.stringify(summary.decomp.split_ffn_s1, null, 2));
console.log('decomp full', JSON.stringify(summary.decomp.ours_s135, null, 2));
