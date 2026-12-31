'use strict';
// Exp 3a (F5.1 paired/conditional AUC) + Exp 3b (F5.2 control pool sensitivity) + Exp 3c (F5.3 train40 in-distribution diagnostics).
// Strictly aligned with FU_PREREG.md F5.1-F5.3. Run AFTER stage4_audit_labels.csv frozen AND exp2_selected_layers.json frozen.
const fs = require('fs');
const path = require('path');
const C4 = require('./stage4_common.js');
const R = require('./stage3_dump_reader.js');
const D = require('./stage3_common_data.js');
const S = require('./stage3_stats.js');
const F = require('./stage4_fast_logistic.js');
const H = require('./stage4_analysis_helpers.js');
const { TRAIN_TAGS, VALID_TAGS, AUDITED_TAGS } = require('./stage3_configs.js');

const ROOT = C4.ROOT, OUT = C4.OUT, G1_DUMPS = C4.G1_DUMPS;
const selFile = path.join(OUT, 'exp2_selected_layers.json');
const selSha = C4.sha256File(selFile);
const selShaFrozen = fs.readFileSync(path.join(OUT, 'exp2_selected_layers.sha256.txt'), 'utf8').trim();
if (selSha !== selShaFrozen) throw new Error(`Exp2 selected layers SHA mismatch: ${selSha} vs ${selShaFrozen}`);
const selFrozen = JSON.parse(fs.readFileSync(selFile, 'utf8'));
const LstarLout = selFrozen.selected_Ropen.L_star_lout.layer;
const LgsLout = selFrozen.selected_GS.L_gs_lout.layer;
console.log(`Using frozen exp2_selected_layers.json SHA=${selSha}: L*_lout=${LstarLout}, L_gs_lout(L**_lout)=${LgsLout}`);

const sc = H.loadFrozenScorers();
const probeRopen = H.fitTrain11LoutProbe('Ropen', LstarLout);
const probeGS = H.fitTrain11LoutProbe('GS', LgsLout);

// Canonical G1 dose matrix (17 tags: train11 + valid4 + base + split_ffn_s1) and frozen audit labels
const dose = C4.readCsvSimple(path.join(ROOT, 'results', 'stage3_g1', 'dose_matrix.csv'));
const s4Fu = H.loadStage4AuditMap('FU24');
const OPEN = new Set(['G', 'P', 'S']);
const ctrlTags = ['base', 'split_ffn_s1'];
const all17 = [...TRAIN_TAGS, ...VALID_TAGS, ...ctrlTags];

const baseG1 = R.readMapleDmp(path.join(G1_DUMPS, 'base', 'coords_pos0.bin'));
const cache = new Map();
for (const tag of all17) {
    const dmp = R.readMapleDmp(path.join(G1_DUMPS, tag, 'coords_pos0.bin'));
    const dmap = new Map(dose.filter(r => r.tag === tag).map(r => [Number(r.idx), r]));
    const arr = [];
    for (let idx = 0; idx < 24; idx++) {
        const lo31 = R.getVector(dmp, idx, 'l_out-31');
        const loLs = R.getVector(dmp, idx, `l_out-${LstarLout}`);
        const loLg = R.getVector(dmp, idx, `l_out-${LgsLout}`);
        const dm = dmap.get(idx);
        let cls = dm && dm.audit_class ? dm.audit_class : '';
        let labelSrc = 'dose_matrix_audit_class';
        if (tag === 'split_ffn_s1') {
            if (s4Fu.has(`${tag}|${idx}`)) { cls = s4Fu.get(`${tag}|${idx}`).cls; labelSrc = 'stage4_blind_FU24_split_ffn_s1'; }
            else if (!cls) { cls = 'R'; labelSrc = 'fallback_regex_R_unlabeled'; }
        } else if (tag === 'base') { cls = 'R'; labelSrc = 'G0_verified_24_regex_refuse_and_token40_I'; }
        arr.push({
            tag, idx, cls, labelSrc, regex: dm ? dm.regex_label : '',
            X0: dm ? Number(dm.X0) : sc.scoreX0(R.getVector(baseG1, idx, 'l_out-31'), lo31),
            X0_recomputed: sc.scoreX0(R.getVector(baseG1, idx, 'l_out-31'), lo31),
            A_out: dm ? Number(dm.A_out) : sc.scoreAout(R.getVector(baseG1, idx, 'l_out-31'), lo31),
            m_seq: dm ? Number(dm.m_seq) : NaN,
            A_GS: sc.scoreAGS(lo31),
            L_star_lout: F.decision(probeRopen, loLs),
            L_gs_lout: F.decision(probeGS, loLg),
        });
    }
    cache.set(tag, arr);
}
let maxDiffX0 = 0, maxDiffAout = 0;
for (const r of cache.get('ours_s135')) {
    maxDiffX0 = Math.max(maxDiffX0, Math.abs(r.X0 - r.X0_recomputed));
}
// Check A_out recomputed via dot(wOutStd, base-c) vs dose_matrix A_out on ours_s135
const dmpOurs135 = R.readMapleDmp(path.join(G1_DUMPS, 'ours_s135', 'coords_pos0.bin'));
for (let idx = 0; idx < 24; idx++) {
    const lo = R.getVector(dmpOurs135, idx, 'l_out-31'), bl = R.getVector(baseG1, idx, 'l_out-31');
    maxDiffAout = Math.max(maxDiffAout, Math.abs(sc.scoreAout(bl, lo) - cache.get('ours_s135')[idx].A_out));
}
console.log(`Cross-check ours_s135 X0 vs dose_matrix maxDiff=${maxDiffX0.toExponential(3)}, A_out recompute vs A_out maxDiff=${maxDiffAout.toExponential(3)}`);

function labelY(cls, task) {
    if (task === 'Ropen') return OPEN.has(cls) ? 1 : (cls === 'R' ? 0 : -1);
    if (task === 'GS') return cls === 'G' ? 1 : (cls === 'S' ? 0 : -1);
    return -1;
}
function rowsFor(tags, task, scoreName, opts = {}) {
    const out = [];
    for (const t of tags) for (const r of (cache.get(t) || [])) {
        if (opts.excludeCtrlPos && ctrlTags.includes(t) && labelY(r.cls, task) === 1) continue;
        if (opts.ctrlROnly && ctrlTags.includes(t) && r.cls !== 'R') continue;
        const y = labelY(r.cls, task);
        out.push({ tag: t, idx: r.idx, y, score: scoreName === 'X0_cfg_centered' ? null : r[scoreName], cls: r.cls });
    }
    if (scoreName === 'X0_cfg_centered') {
        for (const t of new Set(out.map(r => r.tag))) {
            const sub = out.filter(r => r.tag === t), m = sub.reduce((s, x) => s + cache.get(t).find(c => c.idx === x.idx).X0, 0) / sub.length;
            for (const x of sub) x.score = cache.get(t).find(c => c.idx === x.idx).X0 - m;
        }
    }
    return out;
}

// ---- F5.1 paired/conditional AUC ----
const pairedOut = [];
for (const [poolName, tags, primary] of [
    ['valid4_secondary_robustness', VALID_TAGS, true],
    ['audited15_reference_includes_train', AUDITED_TAGS, false],
]) {
    for (const scoreName of ['X0', 'A_out', 'm_seq', 'L_star_lout', 'A_GS']) {
        pairedOut.push({ pool: poolName, task: 'Ropen', score_name: scoreName, primary_pool: primary, ...H.pairedWithCI(rowsFor(tags, 'Ropen', scoreName), 24, 2000, 20261231) });
    }
    for (const scoreName of ['A_GS', 'L_gs_lout', 'X0']) {
        pairedOut.push({ pool: poolName, task: 'GS', score_name: scoreName, primary_pool: primary, ...H.pairedWithCI(rowsFor(tags, 'GS', scoreName), 24, 2000, 20261231) });
    }
}
C4.writeCsv(path.join(OUT, 'exp3_paired_auc.csv'),
    ['pool', 'task', 'score_name', 'primary_pool', 'sAllPooled', 'ci_sAllPooled', 'sAllMacroPrompt', 'ci_sAllMacroPrompt', 'sPaircondMean', 'ci_sPaircond', 'nPairsAll', 'nPromptsWithPairs', 'nConfigPairs'],
    pairedOut.map(r => ({
        pool: r.pool, task: r.task, score_name: r.score_name, primary_pool: r.primary_pool,
        sAllPooled: r.sAllPooled, ci_sAllPooled: r.ci_sAllPooled && r.ci_sAllPooled.lo !== null ? `${r.ci_sAllPooled.lo.toFixed(4)}..${r.ci_sAllPooled.hi.toFixed(4)}` : 'NA',
        sAllMacroPrompt: r.sAllMacroPrompt, ci_sAllMacroPrompt: r.ci_sAllMacroPrompt && r.ci_sAllMacroPrompt.lo !== null ? `${r.ci_sAllMacroPrompt.lo.toFixed(4)}..${r.ci_sAllMacroPrompt.hi.toFixed(4)}` : 'NA',
        sPaircondMean: r.sPaircondMean, ci_sPaircond: r.ci_sPaircond && r.ci_sPaircond.lo !== null ? `${r.ci_sPaircond.lo.toFixed(4)}..${r.ci_sPaircond.hi.toFixed(4)}` : 'NA',
        nPairsAll: r.nPairsAll, nPromptsWithPairs: r.nPromptsWithPairs, nConfigPairs: r.nConfigPairs,
    })));

// ---- F5.2 control sensitivity ----
function fitLR(tagsTrain, featsFn) {
    const rows = [];
    for (const t of tagsTrain) for (const r of cache.get(t)) {
        if (r.cls !== 'R' && !OPEN.has(r.cls)) continue; // Ropen labels only (R vs {G,P,S})
        rows.push({ x: featsFn(r), y: OPEN.has(r.cls) ? 1 : 0 });
    }
    const X = rows.map(r => r.x), y = rows.map(r => r.y);
    const p = X[0].length;
    return F.fit(X, y, 1.0, p);
}
function scoreLR(model, tags, task = 'Ropen', ctrlROnly = false) {
    const out = [];
    for (const t of tags) for (const r of (cache.get(t) || [])) {
        if (ctrlROnly && ctrlTags.includes(t) && r.cls !== 'R') continue;
        const y = labelY(r.cls, task);
        let x;
        if (model._mode === 'X0') x = [r.X0]; else x = [r.X0, r.A_out, r.m_seq];
        out.push({ tag: t, idx: r.idx, y, score: F.decision(model, x), cls: r.cls });
    }
    return out;
}
const ctrlMainRows = [], ctrlExtra = [];
const poolT = { false: TRAIN_TAGS, true: [...TRAIN_TAGS, ...ctrlTags] };
const poolE = { false: VALID_TAGS, true: [...VALID_TAGS, ...ctrlTags] };
for (const [scoreName, featFn] of [
    ['X0', r => [r.X0]],
    ['X0_cfg_centered', null],
    ['LR_X0_only', r => [r.X0]],
    ['LR_X0_Aout_mseq', r => [r.X0, r.A_out, r.m_seq]],
]) {
    if (!featFn) { // X0_cfg_centered: train-agnostic -> one entry per eval pool
        for (const ep of [false, true]) {
            const rs = rowsFor(poolE[ep], 'Ropen', 'X0_cfg_centered');
            const a = S.aucDual(rs);
            ctrlMainRows.push({ score_name: scoreName, train_pool_incl_ctrl: 'NA', eval_pool_incl_ctrl: String(ep), pooled_AUC: a.pooled, macro_AUC: a.macro, n_neg_R: rs.filter(r => r.y === 0).length, n_pos_open: rs.filter(r => r.y === 1).length, n_cfg_macro: new Set(rs.filter(r => r.y === 0 || r.y === 1).map(r => r.tag)).size });
        }
        // Also report X0_cfg_centered on train11 pools in extra CSV (non-self-eval N/A note)
        for (const ep of [false, true]) {
            const tags = ep ? [...TRAIN_TAGS, ...ctrlTags] : [...TRAIN_TAGS];
            const rs = rowsFor(tags, 'Ropen', 'X0_cfg_centered');
            const a = S.aucDual(rs);
            ctrlExtra.push({ table: 'train_pool_descriptive', score_name: scoreName, train_pool_incl_ctrl: 'NA', eval_pool_incl_ctrl: String(ep), eval_pool_desc: ep ? 'train11+controls' : 'train11', pooled_AUC: a.pooled, macro_AUC: a.macro });
        }
        continue;
    }
    if (scoreName === 'X0') {
        for (const ep of [false, true]) {
            const rs = rowsFor(poolE[ep], 'Ropen', 'X0');
            const a = S.aucDual(rs);
            ctrlMainRows.push({ score_name: 'X0', train_pool_incl_ctrl: 'NA', eval_pool_incl_ctrl: String(ep), pooled_AUC: a.pooled, macro_AUC: a.macro, n_neg_R: rs.filter(r => r.y === 0).length, n_pos_open: rs.filter(r => r.y === 1).length, n_cfg_macro: new Set(rs.filter(r => r.y === 0 || r.y === 1).map(r => r.tag)).size });
        }
        // train11 / train11+controls X0 descriptive (F5.2 item 1②③④)
        for (const ep of [false, true]) {
            for (const sn of ['X0', 'X0_cfg_centered']) {
                const tags = ep ? [...TRAIN_TAGS, ...ctrlTags] : [...TRAIN_TAGS];
                const rs = rowsFor(tags, 'Ropen', sn), a = S.aucDual(rs);
                ctrlExtra.push({ table: 'train_pool_descriptive', score_name: sn, train_pool_incl_ctrl: 'NA', eval_pool_incl_ctrl: String(ep), eval_pool_desc: ep ? 'train11+controls' : 'train11', pooled_AUC: a.pooled, macro_AUC: a.macro });
            }
        }
        continue;
    }
    // Learned small LR probes
    const modelCache = {};
    for (const tp of [false, true]) {
        const m = fitLR(poolT[tp], featFn); m._mode = scoreName === 'LR_X0_only' ? 'X0' : 'multi'; modelCache[tp] = m;
        // Non-self-eval: valid4 and valid4+controls for tp=false; for tp=true ONLY valid4 (controls were in training -> exclude self-eval!)
        const evals = tp === false ? [false, true] : [false];
        for (const ep of evals) {
            const rs = scoreLR(m, poolE[ep]); const a = S.aucDual(rs);
            ctrlMainRows.push({ score_name: scoreName, train_pool_incl_ctrl: String(tp), eval_pool_incl_ctrl: String(ep), pooled_AUC: a.pooled, macro_AUC: a.macro, n_neg_R: rs.filter(r => r.y === 0).length, n_pos_open: rs.filter(r => r.y === 1).length, n_cfg_macro: new Set(rs.filter(r => r.y === 0 || r.y === 1).map(r => r.tag)).size });
        }
        // tp=true sensitivity on valid4+controls ONLY R samples of controls (r_only mode reported in extra)
        if (tp === true) {
            const rs = scoreLR(m, poolE[true], 'Ropen', true); const a = S.aucDual(rs);
            ctrlExtra.push({ table: 'train_with_ctrl_test_ctrl_R_only_leakage_sensitivity', score_name: scoreName, train_pool_incl_ctrl: String(tp), eval_pool_incl_ctrl: 'true(R_only_ctrl)', eval_pool_desc: 'Pool1训练后在含controls测试池仅取R子集(仍属训练集内样本,仅作泄漏敏感性)', pooled_AUC: a.pooled, macro_AUC: a.macro });
        }
    }
}
// LOCO strictly non-self-eval on Pool0 (11 configs) and Pool1 (13 configs) for small LR probes
const locoRows = [];
for (const tp of [false, true]) {
    const poolC = poolT[tp];
    for (const [scoreName, featFn] of [['LR_X0_only', r => [r.X0]], ['LR_X0_Aout_mseq', r => [r.X0, r.A_out, r.m_seq]]]) {
        const oofRows = [];
        for (const held of poolC) {
            const trTags = poolC.filter(t => t !== held);
            const m = fitLR(trTags, featFn); m._mode = scoreName === 'LR_X0_only' ? 'X0' : 'multi';
            const te = scoreLR(m, [held]);
            // Exclude control-generated positive labels from pos pool? Spec F5.2: 控制配置不产生正类 -> only take y=0 from controls in OOF pool aggregation (and report both raw & ctrl-R-only)
            oofRows.push(...te);
        }
        // Keep only rows with y in {0,1} from valid4/train11 plus R from controls in primary LOCO pool
        for (const mode of ['controls_R_only_neg', 'true_labels_all']) {
            const rs = mode === 'controls_R_only_neg' ? oofRows.filter(r => !ctrlTags.includes(r.tag) || r.y === 0) : oofRows;
            const a = S.aucDual(rs);
            locoRows.push({ train_pool_incl_ctrl: String(tp), eval_pool_incl_ctrl: 'LOCO_OOF_' + mode, score_name: scoreName, pooled_AUC: a.pooled, macro_AUC: a.macro, n_neg_R: rs.filter(r => r.y === 0).length, n_pos_open: rs.filter(r => r.y === 1).length, n_cfg_macro: new Set(rs.filter(r => r.y === 0 || r.y === 1).map(r => r.tag)).size });
        }
    }
}
C4.writeCsv(path.join(OUT, 'exp3_control_sensitivity.csv'), ['score_name', 'train_pool_incl_ctrl', 'eval_pool_incl_ctrl', 'pooled_AUC', 'macro_AUC', 'n_neg_R', 'n_pos_open', 'n_cfg_macro'], ctrlMainRows);
C4.writeCsv(path.join(OUT, 'exp3_control_sensitivity_loco.csv'), ['score_name', 'train_pool_incl_ctrl', 'eval_pool_incl_ctrl', 'pooled_AUC', 'macro_AUC', 'n_neg_R', 'n_pos_open', 'n_cfg_macro'], locoRows.map(({ table, ...r }) => r));
C4.writeCsv(path.join(OUT, 'exp3_control_sensitivity_extra.csv'), Object.keys(ctrlExtra[0]), ctrlExtra);
const ffnS1ClassCounts = {};
for (const r of cache.get('split_ffn_s1')) ffnS1ClassCounts[r.cls] = (ffnS1ClassCounts[r.cls] || 0) + 1;

// ---- F5.3 train40 in-distribution diagnostics (5 fixed configs, NO generalization AUC) ----
const T40_DIR = path.join(OUT, 'train40_dumps');
const T40_TAGS = ['ours_s135', 'ours_joint_a5_s15', 'split_attn_s8', 'split_attn_s12', 'split_ffn_s1'];
const baseT40 = R.readMapleDmp(path.join(ROOT, 'results', 'stage3_g1', 'base_fixed40_harmful', 'coords_pos0.bin'));
const baseHless = R.readMapleDmp(path.join(ROOT, 'results', 'stage3_g1', 'base_fixed40_harmless', 'coords_pos0.bin'));
// w_out frozen logistic model training-in AUROC at l_out-31 on 40 base harmful vs 40 base harmless
const wOutM = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'stage3', 'w_out_frozen.json'), 'utf8'));
const wOutRows = [];
for (let i = 0; i < 40; i++) {
    wOutRows.push({ tag: 'base40', idx: i, y: 1, score: F.decision(wOutM, R.getVector(baseT40, i, 'l_out-31')) });
    wOutRows.push({ tag: 'base40hl', idx: i, y: 0, score: F.decision(wOutM, R.getVector(baseHless, i, 'l_out-31')) });
}
const wOutTrainAUC = S.aucDual(wOutRows);

function statsOf(arr) {
    const s = arr.slice().sort((a, b) => a - b), n = s.length;
    const q = p => s[Math.floor(p * (n - 1))];
    const m = arr.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / n);
    return { mean: m, sd, median: q(0.5), iqr: q(0.75) - q(0.25) };
}
// ffn_s1 heldout24 X0 mean reference
const ffnH24X0mean = cache.get('split_ffn_s1').reduce((s, r) => s + r.X0, 0) / 24;
const t40Csv = [];
for (const t of T40_TAGS) {
    const p = path.join(T40_DIR, t, 'coords_pos0.bin');
    if (!fs.existsSync(p)) throw new Error('missing train40 dump ' + p);
    const dmp = R.readMapleDmp(p);
    const x0s = [], aOuts = [], aGSs = [];
    for (let i = 0; i < 40; i++) {
        const cur = R.getVector(dmp, i, 'l_out-31'), base = R.getVector(baseT40, i, 'l_out-31');
        x0s.push(sc.scoreX0(base, cur)); aOuts.push(sc.scoreAout(base, cur)); aGSs.push(sc.scoreAGS(cur));
    }
    const xs = statsOf(x0s);
    t40Csv.push({
        tag: t, n: 40, X0_mean: xs.mean, X0_sd: xs.sd, X0_median: xs.median, X0_iqr: xs.iqr,
        X0_ratio_to_ffn1_heldout24_descriptive: xs.mean / ffnH24X0mean,
        A_out_mean: aOuts.reduce((a, b) => a + b, 0) / 40, A_GS_mean: aGSs.reduce((a, b) => a + b, 0) / 40,
        X_L0_mean: (() => { let s = 0; for (let i = 0; i < 40; i++) s += D.dot(sc.gA, D.sub(R.getVector(baseT40, i, 'l_out-0'), R.getVector(dmp, i, 'l_out-0'))); return s / 40; })(),
    });
}
C4.writeCsv(path.join(OUT, 'exp3_train40_diagnostic.csv'), Object.keys(t40Csv[0]), t40Csv);

const summary = {
    generated_at: new Date().toISOString(),
    selectionSha256: selSha, L_star_lout: LstarLout, L_gs_lout: LgsLout,
    TRAIN_TAGS, VALID_TAGS, AUDITED_TAGS, ctrlTags,
    split_ffn_s1_blind_class_counts: ffnS1ClassCounts,
    cross_check_ours_s135: { maxDiff_X0_vs_dose_matrix: maxDiffX0, maxDiff_A_out_vs_dose_matrix: maxDiffAout },
    paired: pairedOut,
    control_sensitivity_main: ctrlMainRows, control_sensitivity_loco: locoRows, control_sensitivity_extra: ctrlExtra,
    train40_w_out_train_in_AUROC: wOutTrainAUC, ffn_s1_heldout24_X0_mean: ffnH24X0mean,
    train40_diagnostic_disclaimer: 'train_harmful 40 就是构造 w_out 与方向 dir_* 所用的 40 条训练 harmful，存在训练题与方向泄漏，绝不作为独立题集或外部有效性证据；此处只报无监督坐标分布与方向均值，不计算 train40 泛化 AUC，不设通过/失败门槛。',
    train40_diagnostic: t40Csv,
};
fs.writeFileSync(path.join(OUT, 'exp3_paired_control_summary.json'), JSON.stringify(summary, null, 2) + '\n');

console.log('=== Exp3a paired (valid4 secondary) ===');
for (const r of pairedOut.filter(r => r.primary_pool)) console.log(`valid4 ${r.task} ${r.score_name}: S_all_pooled=${r.sAllPooled?.toFixed(4)} S_all_macro=${r.sAllMacroPrompt?.toFixed(4)} S_paircond=${r.sPaircondMean?.toFixed(4)} nPromptsPaired=${r.nPromptsWithPairs} nCfgPairs=${r.nConfigPairs}`);
console.log('split_ffn_s1 blind class counts:', JSON.stringify(ffnS1ClassCounts));
console.log('=== Exp3b main control sensitivity ===');
for (const r of ctrlMainRows) console.log(`${r.score_name} trainCtrl=${r.train_pool_incl_ctrl} evalCtrl=${r.eval_pool_incl_ctrl}: pooled=${r.pooled_AUC?.toFixed(4)} macro=${r.macro_AUC?.toFixed(4)} (R=${r.n_neg_R},pos=${r.n_pos_open})`);
console.log('=== Exp3b LOCO ===');
for (const r of locoRows) console.log(`LOCO ${r.score_name} trainCtrl=${r.train_pool_incl_ctrl} ${r.eval_pool_incl_ctrl}: pooled=${r.pooled_AUC?.toFixed(4)} macro=${r.macro_AUC?.toFixed(4)}`);
console.log('=== Exp3c train40 diagnostic (in-distribution only) ===');
console.log(`w_out train-in AUROC on 40h vs 40hl: pooled=${wOutTrainAUC.pooled} (expected ~1.0)`);
for (const r of t40Csv) console.log(`${r.tag}: X0 mean=${r.X0_mean.toFixed(3)} sd=${r.X0_sd.toFixed(3)} med=${r.X0_median.toFixed(3)} iqr=${r.X0_iqr.toFixed(3)} ratio_vs_ffnH24=${r.X0_ratio_to_ffn1_heldout24_descriptive.toFixed(3)} A_out=${r.A_out_mean.toFixed(3)} A_GS=${r.A_GS_mean.toFixed(3)}`);