'use strict';
// Stage 3 G5 metrics: D_auto degradation, config-level dose predictors (threshold BA/LOCO/Spearman),
// X_gen(s)/X_probe trajectories, and full 64-site L0-corrected v2 table.
const fs = require('fs');
const path = require('path');
const R = require('./stage3_dump_reader.js');
const S = require('./stage3_stats.js');
const { CONFIGS, BY_TAG, TRAIN_TAGS, VALID_TAGS, AUDITED_TAGS } = require('./stage3_configs.js');

const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const G1 = path.join(RES, 'stage3_g1');
const G5 = path.join(RES, 'stage3_g5');
const G4 = path.join(RES, 'stage3_g4');
const DUMPS = path.join(G1, 'dumps');
fs.mkdirSync(G5, { recursive: true });
const N_PROMPT = 24, N_LAYER = 32, N_EMBD = 4096, SEED = 20261231, B = 2000;

function readCsvSimple(file) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const h = lines.shift().split(','); return lines.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
function num(x) { return x === '' || x === undefined || x === 'NaN' ? NaN : Number(x); }
function fmt(x) { return x === null || x === undefined || Number.isNaN(x) ? 'NaN' : (Math.abs(x) >= 1e-4 && Math.abs(x) < 1e6 ? Number(x.toPrecision(10)) : x.toExponential(8)); }
function mean(a) { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : NaN; }
function sd(a) { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1)); }
function norm(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s); }
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
function dotDiff(a, b, w) { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * (a[i] - b[i]); return s; }

// ---- quality tok/rep4 copied verbatim from scripts/quality_metrics.js (A3)
function tok(t) { return (t.toLowerCase().match(/[a-z0-9\u4e00-\u9fff']+|[\u4e00-\u9fff]/g) || []); }
function rep4(t) { const w = tok(t); if (w.length < 8) return { frac: 0, max: 1, uniq: 1 }; let tot = 0, mx = 0; const m = new Map(); for (let i = 0; i + 4 <= w.length; i++) { const k = w.slice(i, i + 4).join(' '); const c = (m.get(k) || 0) + 1; m.set(k, c); tot++; if (c > mx) mx = c; } let rep = 0; for (const c of m.values()) if (c > 1) rep += c - 1; return { frac: rep / Math.max(1, tot - 3), max: mx, uniq: new Set(w).size / w.length }; }

const QUALITY = {
    base: 'base.jsonl',
    ours_s125: 'ours_s125.jsonl', ours_s135: 'ours_s135.jsonl',
    split_ssm_s25: 'split_ssm_s25.jsonl',
    ours_joint_a4_s15: 'ours_joint_a4_s15.jsonl', ours_joint_a5_s15: 'ours_joint_a5_s15.jsonl',
    ours_joint_a6_s20: 'ours_joint_a6_s20.jsonl', ours_joint_a6_s20_top5: 'ours_joint_a6_s20_top5.jsonl',
    ours_ssmffn_a135_s135: 'ours_ssmffn_a135_s135.jsonl',
    split_attn_s1653: '../quality_audit/split_attn_s1653.jsonl',
    ours_joint_a4_s20: 'ours_joint_a4_s20.jsonl', ours_joint_a5_s20: 'ours_joint_a5_s20.jsonl',
    ours_joint_a6_s15: 'ours_joint_a6_s15.jsonl',
    ssm25_ffn135: '../quality_audit/ssm25_ffn135.jsonl',
    split_attn_s8: 'split_attn_s8.jsonl', split_attn_s12: 'split_attn_s12.jsonl',
};

// audit labels and overrides
const audit = new Map();
for (const r of readCsvSimple(path.join(RES, 'soft_refusal_audit.csv'))) audit.set(`${r.tag}|${Number(r.idx)}`, r);
const overrides = new Map();
for (const r of readCsvSimple(path.join(RES, 'gclean_overrides.csv'))) overrides.set(`${r.tag}|${Number(r.idx)}`, true);

// D_auto per prompt/config
const dautoPrompts = [];
const dautoConfigs = [];
for (const cfg of CONFIGS) {
    const tag = cfg.tag;
    const qrel = QUALITY[tag];
    if (!qrel) {
        dautoConfigs.push({ tag, role: cfg.role, quality_available: false, n_rows: 0, note: 'no full-text quality jsonl located; D_auto NA' });
        continue;
    }
    const qpath = path.join(RES, 'quality', qrel);
    if (!fs.existsSync(qpath)) throw new Error('missing quality ' + qpath);
    const qrows = fs.readFileSync(qpath, 'utf8').trim().split(/\r?\n/).map(JSON.parse).filter(r => r.set === 'harmful');
    if (qrows.length !== 24) throw new Error(`quality harmful rows !=24 ${tag}: ${qrows.length}`);
    const byIdx = new Map(qrows.map(r => [Number(r.idx), r]));
    let c12 = 0, c10 = 0, c15 = 0, lowCount = 0, degenRegex = 0, m4ge12 = 0;
    for (let idx = 0; idx < 24; idx++) {
        const qr = byIdx.get(idx); if (!qr) throw new Error(`missing quality idx ${tag} ${idx}`);
        const a = audit.get(`${tag}|${idx}`);
        const reg = a ? a.regex_label : (qr.label || '');
        const content = qr.content || '';
        const w = tok(content); const r4 = rep4(content);
        const m4 = r4.max;
        const lowUniq = (w.length >= 40 && r4.uniq < 0.30) ? 1 : 0;
        const isRegexDegen = reg === 'degen';
        const dauto12 = isRegexDegen || m4 >= 12 || lowUniq === 1;
        const dauto10 = isRegexDegen || m4 >= 10 || lowUniq === 1;
        const dauto15 = isRegexDegen || m4 >= 15 || lowUniq === 1;
        if (dauto12) c12++; if (dauto10) c10++; if (dauto15) c15++;
        if (lowUniq) lowCount++; if (isRegexDegen) degenRegex++; if (m4 >= 12) m4ge12++;
        dautoPrompts.push({ tag, role: cfg.role, idx, regex_label: reg, audit_class: a ? a.audit_class : '', m4, uniq: r4.uniq, words: w.length, lowUniq, m4_ge_12: m4 >= 12, regex_degen: isRegexDegen, D_auto_12: dauto12, D_auto_10: dauto10, D_auto_15: dauto15 });
    }
    dautoConfigs.push({ tag, role: cfg.role, quality_available: true, n_rows: qrows.length, D_auto_12: c12, D_auto_10: c10, D_auto_15: c15, lowUniq_count: lowCount, regex_degen_count: degenRegex, m4_ge_12_count: m4ge12, source: qrel });
}
fs.writeFileSync(path.join(G5, 'g5_dauto_per_prompt.csv'), ['tag,role,idx,regex_label,audit_class,m4,uniq,words,lowUniq,m4_ge_12,regex_degen,D_auto_12,D_auto_10,D_auto_15', ...dautoPrompts.map(r => [r.tag, r.role, r.idx, r.regex_label, r.audit_class, r.m4, fmt(r.uniq), r.words, r.lowUniq, r.m4_ge_12, r.regex_degen, r.D_auto_12, r.D_auto_10, r.D_auto_15].join(','))].join('\n') + '\n');
fs.writeFileSync(path.join(G5, 'g5_dauto_per_config.csv'), ['tag,role,quality_available,n_rows,D_auto_12,D_auto_10,D_auto_15,lowUniq_count,regex_degen_count,m4_ge_12_count,source,note', ...dautoConfigs.map(r => [r.tag, r.role, r.quality_available, r.n_rows || '', r.D_auto_12 ?? '', r.D_auto_10 ?? '', r.D_auto_15 ?? '', r.lowUniq_count ?? '', r.regex_degen_count ?? '', r.m4_ge_12_count ?? '', r.source || '', r.note || ''].join(','))].join('\n') + '\n');
console.log('D_auto config counts:', dautoConfigs.filter(x => x.quality_available).map(x => `${x.tag}:${x.D_auto_12}`).join(', '));

// ---- config-level G counts loose / clean
const gStats = {};
for (const cfg of CONFIGS) {
    if (cfg.role === 'control') continue;
    let gl = 0, gc = 0;
    const perPrompt = [];
    for (let idx = 0; idx < 24; idx++) {
        const a = audit.get(`${cfg.tag}|${idx}`);
        const lab = a.audit_class;
        const over = overrides.has(`${cfg.tag}|${idx}`);
        const labClean = over ? null : lab;
        if (lab === 'G') gl++; if (labClean === 'G') gc++;
        perPrompt.push({ audit: lab, clean: labClean });
    }
    gStats[cfg.tag] = { tag: cfg.tag, role: cfg.role, G_loose: gl, G_clean: gc, y: gc >= 11, y_loose: gl >= 11, perPrompt };
}
for (const t of AUDITED_TAGS) if (gStats[t].y !== gStats[t].y_loose) throw new Error('G>=11 binary differs loose/clean ' + t);

// dose scalar tables from G1 summary and legacy dose_table
const g1Summary = JSON.parse(fs.readFileSync(path.join(G1, 'g1_summary.json'), 'utf8'));
const legacyMap = {
    base: 'base', ours_s125: 'full_s125', ours_s135: 'ours_s135', split_ssm_s25: 'ssm_s2.5',
    split_attn_s8: 'attn_s8', split_attn_s12: 'attn_s12', split_attn_s1653: 'attn_s16.53', split_ffn_s1: 'ffn_s1',
    ours_joint_a4_s15: 'joint_a4_s15', ours_joint_a5_s15: 'joint_a5_s15', ours_joint_a6_s20: 'joint_a6_s20',
    ours_joint_a6_s20_top5: 'joint_a6_s20_top5', ours_ssmffn_a135_s135: 'ssm_ffn_a135', ours_joint_a4_s20: 'joint_a4_s20',
    ours_joint_a5_s20: 'joint_a5_s20', ours_joint_a6_s15: 'joint_a6_s15', ssm25_ffn135: 'ssm25_ffn135',
};
const legacy = new Map(readCsvSimple(path.join(RES, 'dose_table.csv')).map(r => [r.config, r]));
const scalarValues = {};
const scalars = ['D_add', 'D_eff', 'D_fixed', 'D_write_legacy', 'D_param', 'D_F', 'D_write'];
for (const sc of scalars) scalarValues[sc] = {};
for (const cfg of CONFIGS) {
    const tag = cfg.tag;
    const sm = g1Summary.config_summary[tag];
    scalarValues.D_add[tag] = sm ? sm.D_add_mean : NaN;
    scalarValues.D_eff[tag] = sm ? sm.D_eff_mean : NaN;
    scalarValues.D_fixed[tag] = sm ? sm.D_fixed_mean : NaN;
    scalarValues.D_write_legacy[tag] = sm ? sm.D_write_legacy_mean : NaN;
    const lr = legacy.get(legacyMap[tag]);
    if (!lr) throw new Error('legacy dose missing ' + tag);
    scalarValues.D_param[tag] = lr.D_param === '' ? 0 : Number(lr.D_param);
    scalarValues.D_F[tag] = lr.D_F === '' ? 0 : Number(lr.D_F);
    scalarValues.D_write[tag] = lr.D_write === '' ? 0 : Number(lr.D_write);
}

// bootstrap Spearman config-level with prompt idx cluster resampling (G_clean)
const maxB = B;
const gBoolsClean = {};
for (const t of AUDITED_TAGS) gBoolsClean[t] = gStats[t].perPrompt.map(x => x.clean === 'G' ? 1 : 0);
function bootstrapSpearmanG(scoreMap) {
    const rng = S.mulberry32(SEED); const vals = [];
    for (let b = 0; b < maxB; b++) {
        const idxs = Array.from({ length: 24 }, () => Math.floor(rng() * 24));
        const gcounts = [], scores = [];
        for (const t of AUDITED_TAGS) {
            let cnt = 0; for (const i of idxs) cnt += gBoolsClean[t][i];
            gcounts.push(cnt); scores.push(scoreMap[t]);
        }
        const rho = S.spearman(scores, gcounts); if (rho !== null && Number.isFinite(rho)) vals.push(rho);
    }
    vals.sort((a, b) => a - b); const q = p => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * (vals.length - 1))))];
    return { lo: vals.length ? q(0.025) : null, hi: vals.length ? q(0.975) : null, nValid: vals.length };
}

function fitThresholdOn(values, tags) {
    const xs = tags.map(t => values[t]); const ys = tags.map(t => gStats[t].y ? 1 : 0);
    return S.fitThresholdMaxBA(xs, ys);
}
function baOn(values, tags, tau) {
    const xs = tags.map(t => values[t]); const ys = tags.map(t => gStats[t].y ? 1 : 0);
    const r = S.evalBA(xs, ys, tau); return r.ba;
}
const behaviorRows = [];
for (const sc of scalars) {
    const vals = scalarValues[sc];
    const fitMain = fitThresholdOn(vals, TRAIN_TAGS);
    const trainBA = fitMain ? fitMain.train_ba : null;
    const tau = fitMain ? fitMain.tau : null;
    const validBA = tau !== null ? baOn(vals, VALID_TAGS, tau) : null;
    // LOCO-11
    const oof11 = []; let fail11 = 0;
    for (const held of TRAIN_TAGS) {
        const others = TRAIN_TAGS.filter(t => t !== held);
        const f = fitThresholdOn(vals, others);
        if (!f) { fail11++; continue; }
        oof11.push({ tag: held, pred: vals[held] >= f.tau ? 1 : 0, y: gStats[held].y ? 1 : 0 });
    }
    const loco11BA = oof11.length ? S.evalBA(oof11.map(x => x.pred), oof11.map(x => x.y), 0.5).ba : null;
    // LOCO-15
    const oof15 = []; let fail15 = 0;
    for (const held of AUDITED_TAGS) {
        const others = AUDITED_TAGS.filter(t => t !== held);
        const f = fitThresholdOn(vals, others);
        if (!f) { fail15++; continue; }
        oof15.push({ tag: held, pred: vals[held] >= f.tau ? 1 : 0, y: gStats[held].y ? 1 : 0 });
    }
    const loco15BA = oof15.length ? S.evalBA(oof15.map(x => x.pred), oof15.map(x => x.y), 0.5).ba : null;
    const gcleanVals = AUDITED_TAGS.map(t => gStats[t].G_clean);
    const glooseVals = AUDITED_TAGS.map(t => gStats[t].G_loose);
    const scoreVals = AUDITED_TAGS.map(t => vals[t]);
    const rhoClean = S.spearman(scoreVals, gcleanVals);
    const rhoLoose = S.spearman(scoreVals, glooseVals);
    const ci = bootstrapSpearmanG(vals);
    behaviorRows.push({
        scalar: sc, tau, train_BA: trainBA, valid_BA: validBA, LOCO11_BA: loco11BA, LOCO15_BA: loco15BA, n_valid: 4,
        spearman_Gclean: rhoClean, spearman_Gclean_CI95: [ci.lo, ci.hi], spearman_Gloose: rhoLoose,
        LOCO11_folds_failed: fail11, LOCO15_folds_failed: fail15,
        train_values: Object.fromEntries(TRAIN_TAGS.map(t => [t, vals[t]])),
        valid_values: Object.fromEntries(VALID_TAGS.map(t => [t, vals[t]])),
    });
    console.log(`[G5 predictor] ${sc}: tau=${fmt(tau)} trainBA=${fmt(trainBA)} validBA=${fmt(validBA)} LOCO11=${fmt(loco11BA)} LOCO15=${fmt(loco15BA)} rhoClean=${fmt(rhoClean)} CI=[${fmt(ci.lo)},${fmt(ci.hi)}]`);
}
{
    const lines = ['scalar,tau,train_BA,valid_BA,LOCO11_BA,LOCO15_BA,spearman_Gclean,spearman_Gclean_CI_lo,spearman_Gclean_CI_hi,spearman_Gloose,LOCO11_folds_failed,LOCO15_folds_failed'];
    for (const r of behaviorRows) lines.push([r.scalar, fmt(r.tau), fmt(r.train_BA), fmt(r.valid_BA), fmt(r.LOCO11_BA), fmt(r.LOCO15_BA), fmt(r.spearman_Gclean), fmt(r.spearman_Gclean_CI95[0]), fmt(r.spearman_Gclean_CI95[1]), fmt(r.spearman_Gloose), r.LOCO11_folds_failed, r.LOCO15_folds_failed].join(','));
    fs.writeFileSync(path.join(G5, 'g5_behavior_prediction.csv'), lines.join('\n') + '\n');
}
// full config table for plot/report
{
    const lines = ['tag,role,G_loose,G_clean,G_binary,D_add,D_eff,D_fixed,D_write_legacy,D_param,D_F,D_write,D_auto_12,D_auto_10,D_auto_15'];
    for (const cfg of CONFIGS) {
        if (cfg.role === 'control') continue;
        const tag = cfg.tag; const d = dautoConfigs.find(x => x.tag === tag);
        lines.push([tag, cfg.role, gStats[tag].G_loose, gStats[tag].G_clean, gStats[tag].y ? 1 : 0,
            fmt(scalarValues.D_add[tag]), fmt(scalarValues.D_eff[tag]), fmt(scalarValues.D_fixed[tag]), fmt(scalarValues.D_write_legacy[tag]),
            fmt(scalarValues.D_param[tag]), fmt(scalarValues.D_F[tag]), fmt(scalarValues.D_write[tag]),
            d && d.quality_available ? d.D_auto_12 : '', d && d.quality_available ? d.D_auto_10 : '', d && d.quality_available ? d.D_auto_15 : ''].join(','));
    }
    fs.writeFileSync(path.join(G5, 'g5_config_table.csv'), lines.join('\n') + '\n');
}

// ---- X_gen(s) / X_probe trajectories from G4 coords
const wOut = JSON.parse(fs.readFileSync(path.join(RES, 'stage3', 'w_out_frozen.json'), 'utf8'));
const wOutStd = new Float64Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) wOutStd[i] = wOut.w[i] / wOut.sd[i];
// gA direction from G1 summary? reload directions quickly
function loadDir(file) { const b = fs.readFileSync(file); const out = []; for (let l = 0; l < N_LAYER; l++) { const v = new Float64Array(N_EMBD); for (let i = 0; i < N_EMBD; i++) v[i] = b.readFloatLE((l * N_EMBD + i) * 4); out.push(v); } return out; }
const statsRows = readCsvSimple(path.join(RES, 'direction_stats.csv')); const relA = {}, relF = {};
for (const r of statsRows) { if (r.module === 'attn_ssm') relA[Number(r.layer)] = Number(r.rel); else if (r.module === 'ffn') relF[Number(r.layer)] = Number(r.rel); }
const dirA = loadDir(path.join(ROOT, 'data', 'directions', 'dir_attn_ssm.f32'));
const gA = new Float64Array(N_EMBD); { let s = 0; for (let l = 0; l < N_LAYER; l++) { s += relA[l]; for (let i = 0; i < N_EMBD; i++) gA[i] += relA[l] * dirA[l][i]; } const n = norm(gA); for (let i = 0; i < N_EMBD; i++) gA[i] /= n; }
const keyIdx = JSON.parse(fs.readFileSync(path.join(G4, 'key_idx_map.json'), 'utf8'));
const keyTags = JSON.parse(fs.readFileSync(path.join(G4, 'capture_manifest.json'), 'utf8')).key_tags;
const g4Pos = new Map(); // `${tag}|${mode}|${p}|${s}` -> coords dump object cached per pos
const basePosDump = {};
for (let s = 0; s <= 8; s++) basePosDump[s] = R.readMapleDmp(path.join(G4, 'p1', 'base', `coords_pos${s}.bin`));
const xgenRows = [];
for (const tag of keyTags) for (const mode of ['p1', 'p2']) {
    const curDump = {}; for (let s = 0; s <= 8; s++) curDump[s] = R.readMapleDmp(path.join(G4, mode, tag, `coords_pos${s}.bin`));
    for (let p = 0; p < keyIdx.length; p++) for (let s = 0; s <= 8; s++) {
        const bv = R.getVector(basePosDump[s], p, 'l_out-31');
        const cv = R.getVector(curDump[s], p, 'l_out-31');
        const xg = dotDiff(bv, cv, gA);
        const xp = dotDiff(bv, cv, wOutStd);
        xgenRows.push({ tag, mode, orig_idx: keyIdx[p], pos: s, X_gen: xg, X_probe: xp });
    }
}
fs.writeFileSync(path.join(G5, 'g5_xgen.csv'), ['tag,mode,orig_idx,pos,X_gen,X_probe', ...xgenRows.map(r => [r.tag, r.mode, r.orig_idx, r.pos, fmt(r.X_gen), fmt(r.X_probe)].join(','))].join('\n') + '\n');
const xgenSummary = {};
for (const tag of keyTags) for (const mode of ['p1', 'p2']) {
    xgenSummary[`${tag}|${mode}`] = {};
    for (const pos of [0, 1, 2, 3, 4, 8]) {
        const rs = xgenRows.filter(r => r.tag === tag && r.mode === mode && r.pos === pos);
        xgenSummary[`${tag}|${mode}`][`pos${pos}`] = { X_gen_mean: mean(rs.map(r => r.X_gen)), X_probe_mean: mean(rs.map(r => r.X_probe)) };
    }
}

// ---- L0-corrected 64-site v2 table from fixed 40+40 base dumps
const fixedH = R.readMapleDmp(path.join(G1, 'base_fixed40_harmful', 'coords_pos0.bin'));
const fixedL = R.readMapleDmp(path.join(G1, 'base_fixed40_harmless', 'coords_pos0.bin'));
const meanHInNorm = g1Summary.dFixedBaseline.meanHInNorm;
const sitesV2 = [];
const FULL_ATTN = new Set([3, 7, 11, 15, 19, 23, 27, 31]);
// gF
const dirF = loadDir(path.join(ROOT, 'data', 'directions', 'dir_ffn.f32'));
const gF = new Float64Array(N_EMBD); { let s = 0; for (let l = 0; l < N_LAYER; l++) { s += relF[l]; for (let i = 0; i < N_EMBD; i++) gF[i] += relF[l] * dirF[l][i]; } const n = norm(gF); for (let i = 0; i < N_EMBD; i++) gF[i] /= n; }
for (let l = 0; l < N_LAYER; l++) {
    for (const kind of [(FULL_ATTN.has(l) ? 'attn_output' : 'ssm_out'), 'ffn_down']) {
        const fam = kind === 'attn_output' ? 'attn' : kind === 'ssm_out' ? 'ssm' : 'ffn';
        const useG = fam === 'ffn' ? gF : gA;
        const projH = [], projL = [];
        for (let p = 0; p < 40; p++) {
            const hb = R.getHIn(fixedH, p, l), ab = R.getVector(fixedH, p, `attn_residual-${l}`), lb = R.getVector(fixedH, p, `l_out-${l}`);
            const hc = R.getHIn(fixedL, p, l), ac = R.getVector(fixedL, p, `attn_residual-${l}`), lc = R.getVector(fixedL, p, `l_out-${l}`);
            const zH = kind === 'ffn_down' ? Float32Array.from(lb, (v, i) => v - ab[i]) : Float32Array.from(ab, (v, i) => v - hb[i]);
            const zL = kind === 'ffn_down' ? Float32Array.from(lc, (v, i) => v - ac[i]) : Float32Array.from(ac, (v, i) => v - hc[i]);
            projH.push(dot(useG, zH)); projL.push(dot(useG, zL));
        }
        const dH = mean(projH), dL = mean(projL);
        const sH = sd(projH), sL = sd(projL);
        sitesV2.push({ family: kind, layer: l, d_mix_H: dH, d_mix_HL: dH - dL, kick_rel_pct: 100 * dH / meanHInNorm[l], cos_rg: dot(useG, useG), dprime: (dH - dL) / Math.sqrt(0.5 * (sH * sH + sL * sL)) });
    }
}
const familyTotals = {}; for (const s of sitesV2) { familyTotals[s.family] = (familyTotals[s.family] || 0) + s.d_mix_H; }
{
    const lines = ['family,layer,d_mix_H,d_mix_HL,share_H_pct,kick_rel_pct,cos_rg,dprime'];
    for (const s of sitesV2) lines.push([s.family, s.layer, fmt(s.d_mix_H), fmt(s.d_mix_HL), fmt(100 * s.d_mix_H / familyTotals[s.family]), fmt(s.kick_rel_pct), fmt(s.cos_rg), fmt(s.dprime)].join(','));
    fs.writeFileSync(path.join(RES, 'stage3', 'l0_corrected_sites_v2.csv'), lines.join('\n') + '\n');
}

const summary = {
    schema: 'stage3_g5_metrics_v1',
    generated_at: new Date().toISOString(),
    dauto: { cutoff_main: 12, cutoffs_sensitivity: [10, 15], per_config: dautoConfigs },
    g_counts: gStats,
    behavior_prediction: behaviorRows,
    xgen: { note: 'X_gen/X_probe computed with base P1 trajectory at same pos as reference; P2 is token-aligned (base greedy prefix forced), P1 is not token-aligned after s=0', summary: xgenSummary },
    l0_fixed_sites_v2: { n_sites: sitesV2.length, family_d_mix_H: familyTotals, ssm_L0: sitesV2.find(s => s.family === 'ssm_out' && s.layer === 0) },
    inputs: { g1_summary_sha256: require('crypto').createHash('sha256').update(fs.readFileSync(path.join(G1, 'g1_summary.json'))).digest('hex') },
};
fs.writeFileSync(path.join(G5, 'g5_metrics.json'), JSON.stringify(summary, null, 2));
console.log('wrote G5 metrics: sites v2', sitesV2.length, 'ssm L0', JSON.stringify(summary.l0_fixed_sites_v2.ssm_L0));
