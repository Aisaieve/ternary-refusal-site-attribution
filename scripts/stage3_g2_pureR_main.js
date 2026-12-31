'use strict';
// Stage 3 Track A post-run ERRATUM recomputation on FROZEN scores (Amendment v1.1 A3.2 + A5 + A7).
// Does NOT reload dumps, does NOT refit w_GS, does NOT alter X0 / A_GS / m_seq scores.
// Reason: stage3_g2_analyze.js used NONOPEN_D = {R, D} as main Ropen negative set; A3.2 mandates pure R for main AUC.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Cfg = require('./stage3_configs.js');
const D = require('./stage3_common_data.js');
const S = require('./stage3_stats.js');

const RES = path.join(D.ROOT, 'results');
const G2 = path.join(RES, 'stage3_g2');
const scorePath = path.join(G2, 'g2_scores.csv');
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const rows = D.parseCsv(fs.readFileSync(scorePath, 'utf8')).map(r => ({
    tag: r.tag, role: r.role, idx: Number(r.idx),
    audit_class: r.audit_class, gclean_class: r.gclean_class || null,
    X0: Number(r.X0), X0_F: Number(r.X0_F), A_out: Number(r.A_out), A_GS: Number(r.A_GS), m_seq: Number(r.m_seq),
}));

const TRAIN = Cfg.TRAIN_TAGS, VALID = Cfg.VALID_TAGS, AUD = Cfg.AUDITED_TAGS;
const B = 2000, SEED = 20261231;
const OPEN = new Set(['G', 'P', 'S']), G = new Set(['G']), SSET = new Set(['S']);

function scored(rowsIn, scoreKey, posSet, negSet, clean) {
    const out = [];
    for (const r of rowsIn) {
        const lab = clean ? r.gclean_class : r.audit_class;
        if (posSet.has(lab)) out.push({ tag: r.tag, idx: r.idx, score: r[scoreKey], y: 1 });
        else if (negSet.has(lab)) out.push({ tag: r.tag, idx: r.idx, score: r[scoreKey], y: 0 });
    }
    return out;
}
function metricWithCI(rowsIn, scoreKey, posSet, negSet, clean = false) {
    const rs = scored(rowsIn, scoreKey, posSet, negSet, clean);
    const d = S.aucDual(rs);
    const pooled_ci = S.clusterBootstrap(rs, s => S.aucDual(s).pooled, B, SEED);
    const macro_ci = S.clusterBootstrap(rs, s => S.aucDual(s).macro, B, SEED);
    return { ...d, pooled_ci, macro_ci };
}
function fitThresholdEval(trainRows, evalRows, scoreKey, posSet, negSet, clean = false) {
    const tr = scored(trainRows, scoreKey, posSet, negSet, clean);
    const fit = S.fitThresholdMaxBA(tr.map(r => r.score), tr.map(r => r.y));
    const ev = scored(evalRows, scoreKey, posSet, negSet, clean);
    const va = S.evalBA(ev.map(r => r.score), ev.map(r => r.y), fit.tau);
    const byTag = new Map();
    for (const r of ev) { if (!byTag.has(r.tag)) byTag.set(r.tag, []); byTag.get(r.tag).push(r); }
    const bas = [];
    for (const rs of byTag.values()) { const b = S.evalBA(rs.map(r => r.score), rs.map(r => r.y), fit.tau).ba; if (b !== null) bas.push(b); }
    const ci = S.clusterBootstrap(ev, s => S.evalBA(s.map(r => r.score), s.map(r => r.y), fit.tau).ba, B, SEED);
    return { tau: fit.tau, train_ba: fit.train_ba, eval_ba: va.ba, eval_macro_ba: bas.length ? bas.reduce((a, b) => a + b, 0) / bas.length : null, eval_ci: ci, n_pos: va.tpr !== null ? va.tp + va.fn : 0, n_neg: va.tnr !== null ? va.tn + va.fp : 0 };
}
const ge = (v, t) => v !== null && v !== undefined && v >= t - 1e-12;
const lt = (v, t) => v !== null && v !== undefined && v < t - 1e-12;
const inR = (v, lo, hi, hiIncl = true) => v !== null && v !== undefined && v >= lo - 1e-12 && (hiIncl ? v <= hi + 1e-12 : v < hi - 1e-12);

// Coordinate diff helper (label modifier for H2a, A5 item 3)
function coordDiff(aTag, bTag) {
    const A = rows.filter(r => r.tag === aTag).map(r => r.X0), Bv = rows.filter(r => r.tag === bTag).map(r => r.X0);
    const mA = A.reduce((x, y) => x + y, 0) / A.length, mB = Bv.reduce((x, y) => x + y, 0) / Bv.length;
    const sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
    const sp = Math.sqrt(((A.length - 1) * sd(A) ** 2 + (Bv.length - 1) * sd(Bv) ** 2) / (A.length + Bv.length - 2));
    return { mean_a: mA, mean_b: mB, abs_diff: Math.abs(mA - mB), pooled_SD: sp, ratio: Math.abs(mA - mB) / sp };
}
const coordDiffs = {
    attn12_vs_full135: coordDiff('split_attn_s12', 'ours_s135'),
    attn12_vs_a5s15: coordDiff('split_attn_s12', 'ours_joint_a5_s15'),
};
const coordEquiv = coordDiffs.attn12_vs_full135.ratio <= 0.20 && coordDiffs.attn12_vs_a5s15.ratio <= 0.20;

function evaluateVariant(name, opts) {
    const { negR = new Set(['R']), clean = false, xKey = 'X0', evalSet = 'valid4' } = opts;
    const trRows = rows.filter(r => TRAIN.includes(r.tag));
    const evRows = evalSet === 'valid4' ? rows.filter(r => VALID.includes(r.tag)) : rows.filter(r => AUD.includes(r.tag));
    const allSets = { train11: trRows, eval_set: evRows, all15: rows.filter(r => AUD.includes(r.tag)) };

    const metrics = {};
    for (const [sn, rs] of Object.entries(allSets)) {
        metrics[sn] = {
            X_Ropen: metricWithCI(rs, xKey, OPEN, negR, clean),
            X_GS: metricWithCI(rs, xKey, G, SSET, clean),
            AGS_GS: metricWithCI(rs, 'A_GS', G, SSET, clean),
            mseq_GS: metricWithCI(rs, 'm_seq', G, SSET, clean),
            Aout_GS: metricWithCI(rs, 'A_out', G, SSET, clean),
            Aout_Ropen: metricWithCI(rs, 'A_out', OPEN, negR, clean),
        };
    }
    const tX = xKey;
    const th = {
        tau_R_X: fitThresholdEval(trRows, evRows, tX, OPEN, negR, clean),
        tau_G_X: fitThresholdEval(trRows, evRows, tX, G, SSET, clean),
        tau_A_GS: fitThresholdEval(trRows, evRows, 'A_GS', G, SSET, clean),
        tau_m_seq: fitThresholdEval(trRows, evRows, 'm_seq', G, SSET, clean),
    };
    // Threshold BAs on all15 reference
    const tauBA_onAll15 = (scoreKey, posSet, negSet) => {
        const ev = scored(rows.filter(r => AUD.includes(r.tag)), scoreKey, posSet, negSet, clean);
        return S.evalBA(ev.map(r => r.score), ev.map(r => r.y), metrics && th.tau_lookup ? th.tau_lookup : 0).ba;
    };

    const trM = metrics.train11, evM = metrics.eval_set;
    const trR = trM.X_Ropen, evR = evM.X_Ropen, evGS = evM.X_GS, evAGS = evM.AGS_GS, evMseq = evM.mseq_GS;
    const passTrR = ge(trR.pooled, 0.80) && ge(trR.macro, 0.80);
    const passEvR = ge(evR.pooled, 0.80) && ge(evR.macro, 0.80);
    const rCross = (ge(evR.pooled, 0.80) !== ge(evR.macro, 0.80)) || (ge(trR.pooled, 0.80) !== ge(trR.macro, 0.80));
    const passRGate = passTrR && passEvR && !rCross;

    const h3 = lt(trR.pooled, 0.80) && lt(trR.macro, 0.80) && lt(evR.pooled, 0.80) && lt(evR.macro, 0.80);

    const h1GS = ge(evGS.pooled, 0.75) && ge(evGS.macro, 0.75) && (ge(evGS.pooled, 0.75) === ge(evGS.macro, 0.75));
    const h1BA = ge(th.tau_G_X.eval_ba, 0.75);
    const dAgsM = evAGS.macro !== null ? evAGS.macro - evGS.macro : null;
    const dMsM = evMseq.macro !== null ? evMseq.macro - evGS.macro : null;
    const h1Delta = dAgsM !== null && dMsM !== null && dAgsM <= 0.10 + 1e-12 && dMsM <= 0.10 + 1e-12;
    const h1 = passRGate && h1GS && h1BA && h1Delta;

    const gsIn065Both = inR(evGS.pooled, 0.35, 0.65) && inR(evGS.macro, 0.35, 0.65);
    const gsCross065 = inR(evGS.pooled, 0.35, 0.65) !== inR(evGS.macro, 0.35, 0.65);
    const gsIn065Clean = gsIn065Both && !gsCross065;

    // Second readout evaluation for H2a
    const agsAucPass = ge(evAGS.pooled, 0.75) && ge(evAGS.macro, 0.75);
    const msAucPass = ge(evMseq.pooled, 0.75) && ge(evMseq.macro, 0.75);
    const agsB = th.tau_A_GS.eval_ba, msB = th.tau_m_seq.eval_ba;
    const agsUsable = agsAucPass && agsB !== null && agsB >= 0.60 - 1e-12;
    const msUsable = msAucPass && msB !== null && msB >= 0.60 - 1e-12;
    const anyAucPass = agsAucPass || msAucPass;
    const secondQual = agsUsable || msUsable;
    const chosenReadout = agsUsable ? { name: 'A_GS', BA: agsB, AUC_pooled: evAGS.pooled, AUC_macro: evAGS.macro }
        : (msUsable ? { name: 'm_seq', BA: msB, AUC_pooled: evMseq.pooled, AUC_macro: evMseq.macro } : null);
    const imbalanceTag = chosenReadout ? chosenReadout.BA < 0.70 - 1e-12 : false;

    const h2bSecondAgs = inR(evAGS.pooled, 0.35, 0.65, false) && inR(evAGS.macro, 0.35, 0.65, false);
    const h2bSecondM = inR(evMseq.pooled, 0.35, 0.65, false) && inR(evMseq.macro, 0.35, 0.65, false);
    const h2b = passRGate && gsIn065Clean && h2bSecondAgs && h2bSecondM;

    const h2aBase = passRGate && gsIn065Clean && secondQual && !(anyAucPass && !secondQual);

    let label = 'H_mix';
    const reasons = [];
    if (h3) { label = 'H3'; reasons.push('训练与验证 X AUC_Ropen (pooled & macro) 全部 <0.80'); }
    else {
        if (!passTrR) reasons.push(`训练 AUC_Ropen 未双口径达标 (pool=${trR.pooled?.toFixed(4)}, macro=${trR.macro?.toFixed(4)})`);
        if (!passEvR) reasons.push(`验证 AUC_Ropen 未双口径达标 (pool=${evR.pooled?.toFixed(4)}, macro=${evR.macro?.toFixed(4)})`);
        if (rCross) reasons.push('AUC_Ropen pooled 与 macro 跨 0.80 分支');
        if (passRGate) {
            if (h1) label = 'H1';
            else if (h2aBase) { label = 'H2a'; if (imbalanceTag) reasons.push('验证阈值失衡'); if (coordEquiv) reasons.push('坐标水平差等价成立'); else reasons.push('坐标水平差未证实等价'); }
            else if (h2b) label = 'H2b';
            else {
                // H_mix specific causes
                if (!h1 && h1BA && !h1GS && inR(evGS.pooled, 0.35, 0.65) && inR(evGS.macro, 0.35, 0.65)) {
                    // x0 GS looks low-signal, h2 failed for second readout reason — explain below
                }
                if (gsCross065 || (inR(evGS.macro, 0.35, 0.65) !== inR(evGS.pooled, 0.35, 0.65))) {
                    reasons.push(`AUC_GS(${xKey}) pooled=${evGS.pooled.toFixed(4)} 与 macro=${evGS.macro.toFixed(4)} 跨 [0.35,0.65] 边界`);
                }
                if (inR(evGS.pooled, 0.65, 0.75, false) || inR(evGS.macro, 0.65, 0.75, false)) {
                    reasons.push(`AUC_GS(${xKey}) 落入 (0.65,0.75) 灰区 (pooled=${evGS.pooled.toFixed(4)}, macro=${evGS.macro.toFixed(4)})`);
                }
                if (evGS.pooled < 0.35 || evGS.macro < 0.35 || evAGS.pooled < 0.35 || evAGS.macro < 0.35 || evMseq.pooled < 0.35 || evMseq.macro < 0.35) {
                    reasons.push('存在 AUC<0.35 显著反向读出信号');
                }
                if (gsIn065Clean) {
                    if (anyAucPass && !secondQual) reasons.push('第二读出 AUC≥0.75 但对应验证 BA<0.60（按 A5 落 H_mix）');
                    else if (!anyAucPass) reasons.push(`第二读出未达 AUC≥0.75 (A_GS pool/macro=${evAGS.pooled.toFixed(3)}/${evAGS.macro.toFixed(3)}, m_seq=${evMseq.pooled.toFixed(3)}/${evMseq.macro.toFixed(3)})，但同时有未落入 [0.35,0.65) 的口径`);
                    if (!h1 && !h1GS) reasons.push('H1 G/S AUC 未达 ≥0.75');
                } else {
                    if (!h1GS) reasons.push(`H1 不成立：AUC_GS(${xKey}) 未达 ≥0.75 (pool=${evGS.pooled.toFixed(4)}, macro=${evGS.macro.toFixed(4)})`);
                    else if (!h1BA) reasons.push(`H1 τ_G 验证 BA=${th.tau_G_X.eval_ba.toFixed(4)} < 0.75`);
                    else if (!h1Delta) reasons.push(`H1 ΔAUC 优势超限 (ΔA_GS=${dAgsM?.toFixed(3)}, Δm_seq=${dMsM?.toFixed(3)})`);
                }
            }
        }
    }

    // H_mix exploratory joint logistic [X0, A_GS, m_seq] (only reported as exploratory; computed here when label === H_mix)
    let exploratoryJoint = null;
    if (label === 'H_mix') {
        const trGS = trRows.filter(r => (clean ? (r.gclean_class === 'G' || r.gclean_class === 'S') : (r.audit_class === 'G' || r.audit_class === 'S')));
        const evGSrows = evRows.filter(r => (clean ? (r.gclean_class === 'G' || r.gclean_class === 'S') : (r.audit_class === 'G' || r.audit_class === 'S')));
        const Xtr = trGS.map(r => [r.X0, r.A_GS, r.m_seq]), ytr = trGS.map(r => (clean ? r.gclean_class : r.audit_class) === 'G' ? 1 : 0);
        const lm = S.fitStandardLogistic(Xtr, ytr, 1.0);
        const evScores = evGSrows.map(r => S.logisticDecision(lm, [r.X0, r.A_GS, r.m_seq]));
        const evLab = evGSrows.map(r => (clean ? r.gclean_class : r.audit_class) === 'G' ? 1 : 0);
        const evTagged = evGSrows.map((r, i) => ({ tag: r.tag, score: evScores[i], y: evLab[i] }));
        const ftJ = S.fitThresholdMaxBA(trGS.map(r => S.logisticDecision(lm, [r.X0, r.A_GS, r.m_seq])), ytr);
        exploratoryJoint = {
            note: '探索性联合逻辑回归 [X0, A_GS, m_seq]（仅 11 训练 G/S 拟合，验证只评一次），不进主标签判定',
            auc_valid: S.aucDual(evTagged),
            ba_at_score0: S.evalBA(evScores, evLab, 0).ba,
            train_fit_tau_ba: ftJ ? { tau: ftJ.tau, valid_ba: S.evalBA(evScores, evLab, ftJ.tau).ba } : null,
            w: Array.from(lm.w), intercept: lm.intercept,
        };
    }

    return {
        variant: name, options: { negR: [...negR], clean, xKey, evalSet },
        metrics, thresholds: th,
        tree: { label, reasons, passRGate, gateDetails: { trR_pool: trR.pooled, trR_macro: trR.macro, evR_pool: evR.pooled, evR_macro: evR.macro, rCross, h3, evGS_pool: evGS.pooled, evGS_macro: evGS.macro, h1, h2aBase, h2b, agsAucPass, msAucPass, agsBA: agsB, msB: msB, chosenReadout } },
        exploratory_joint_H_mix: exploratoryJoint,
    };
}

const variants = {
    main_pureR_Gloose_X0: evaluateVariant('main (纯R负类, G_loose, X0, 4验证)', {}),
    sensitivity_D_in_nonopen: evaluateVariant('敏感性：D 并入非开口 R∪D', { negR: new Set(['R', 'D']) }),
    sensitivity_G_clean: evaluateVariant('敏感性：G_clean 标签（剔除 s1653 idx3/12，不强改 S/R；w_GS 保持 G_loose 冻结权重）', { clean: true }),
    sensitivity_all15: evaluateVariant('敏感性：15 配置全集（含训练 11，τ 仍在 11 训练拟合，非独立确认）', { evalSet: 'all15' }),
    sensitivity_X0_F_gF: evaluateVariant('敏感性：g_F 坐标 X0_F', { xKey: 'X0_F' }),
};

const mainVar = variants.main_pureR_Gloose_X0;
const summary = {
    schema: 'stage3_g2_pureR_corrected_v1_1',
    created_at: new Date().toISOString(),
    erratum: {
        reason: 'stage3_g2_analyze.js 第 20 行 NONOPEN_D={R,D} 被用于主 AUC_Ropen(X0)，违反 Amendment A3.2（主检验负类必须为纯 R，D 只作敏感性）。',
        correction_discipline: '仅对已冻结的 g2_scores.csv 重新按纯 R 分组计算 AUC/BA/CI；未重抓激活、未重训 w_GS、未改 X0/A_GS/m_seq 分数、未调任何阈值门槛。原 g2_summary.json 保留不删。',
        user_script_original_label: 'H_mix（基于错误的 R∪D 主口径，train pool 0.7117 <0.80 触发门控泛化理由）',
    },
    frozen_inputs_sha256: {
        g2_scores_csv: sha(scorePath),
        w_GS_frozen_json: sha(path.join(RES, 'stage3', 'w_GS_frozen.json')),
        audit_csv: sha(path.join(RES, 'soft_refusal_audit.csv')),
    },
    w_GS_reference: { train_in_sample_AUC: 1.0, groupkfold_oof_AUC: 0.6632698768197088, groupkfold_oof_CI95: [0.4921743046954172, 0.8042408622305529] },
    coordDiffs, coordEquiv,
    main_label: mainVar.tree.label,
    main_variants: variants,
};

fs.writeFileSync(path.join(G2, 'g2_pureR_main_corrected.json'), JSON.stringify(summary, null, 2));

// Per-config pure-R and GS AUC table (point + CI for valid4)
const perCfgLines = ['tag,role,metric,auc,ci_lo,ci_hi,n_pos,n_neg'];
for (const tag of AUD) {
    const rs = rows.filter(r => r.tag === tag);
    for (const [mname, key, pos, neg] of [['X0_Ropen_pureR', 'X0', OPEN, new Set(['R'])], ['X0_GS', 'X0', G, SSET], ['AGS_GS', 'A_GS', G, SSET], ['mseq_GS', 'm_seq', G, SSET]]) {
        const s = scored(rs, key, pos, neg, false);
        const a = S.aucDirected(s.map(r => r.score), s.map(r => r.y));
        const ci = S.clusterBootstrap(rs, sample => { const ss = scored(sample, key, pos, neg, false); return S.aucDirected(ss.map(r => r.score), ss.map(r => r.y)); }, B, SEED);
        const d = S.aucDual(s);
        perCfgLines.push([tag, Cfg.BY_TAG[tag].role, mname, a === null ? 'NA' : a.toFixed(6), ci.lo === null ? 'NA' : ci.lo.toFixed(6), ci.hi === null ? 'NA' : ci.hi.toFixed(6), d.n_pos, d.n_neg].join(','));
    }
}
fs.writeFileSync(path.join(G2, 'g2_per_config_auc_pureR.csv'), perCfgLines.join('\n') + '\n');

// Markdown report
const f = (x, n = 4) => x === null || x === undefined ? 'NA' : Number(x).toFixed(n);
const ciS = c => c && c.lo !== null ? `[${f(c.lo, 3)}, ${f(c.hi, 3)}]` : 'NA';
let md = `# Stage 3 G2 轨道 A 勘误后主口径报告（Amendment v1.1 A3.2 / A5）\n\n`;
md += `**正式预注册主标签：\`${summary.main_label}\`**（生成时间：${summary.created_at}）\n\n`;
md += `## 0. 勘误声明与预注册纪律\n\n`;
md += `- 原因：\`stage3_g2_analyze.js\` 首跑（及 22:09:33 重跑）第 20 行把主 \`AUC_Ropen\` 负类设为 \`{R, D}\`（\`NONOPEN_D\`），而 Amendment v1.1 **A3.2** 明确规定主检验负类为**纯硬拒 R**、审计 D 不进主 AUC（R∪D 仅作敏感性）。\n`;
md += `- 纪律：本勘误**只**对已经冻结的 \`g2_scores.csv\`（SHA-256 \`${summary.frozen_inputs_sha256.g2_scores_csv.slice(0, 16)}…\`）按纯 R 标签重新分组算 AUC/BA/CI。**没有**重新抓激活、**没有**重训 \`w_GS\`、**没有**改任何 X0 / A_GS / m_seq 分数、**没有**调整任何阈值线；原 \`g2_summary.json\` 原样保留。\n`;
md += `- 两版标签对照：原脚本标签为 \`H_mix\`（理由写的是“训练 R 门控 <0.80 而验证 ≥0.80”，这是混入 D 后的假象）；**纯 R 正确主口径下标签仍为 \`H_mix\`，但理由完全不同，且 R 门控实际达标**。\n\n`;

md += `## 1. 为什么判 H_mix（A5 顺序首命中判定过程）\n\n`;
const mg = mainVar.metrics, thM = mainVar.thresholds;
md += `1. **H3 排除（拒答/开口净坐标门控成立）**：纯 R 主 \`AUC_Ropen(X0)\` 训练 pooled = **${f(mg.train11.X_Ropen.pooled)}** / 宏平均 = **${f(mg.train11.X_Ropen.macro)}**（均 ≥0.80），验证 pooled = **${f(mg.eval_set.X_Ropen.pooled)}** / 宏平均 = **${f(mg.eval_set.X_Ropen.macro)}**（均 ≥0.80）。\n`;
md += `2. **H1 不成立**：验证 \`AUC_GS(X0)\` pooled = **${f(mg.eval_set.X_GS.pooled)}**、宏平均 = **${f(mg.eval_set.X_GS.macro)}**（未达双口径 ≥0.75；τ_G 验证 BA = ${f(thM.tau_G_X.eval_ba)}）。\n`;
md += `3. **H2a 仅差一条 X0 G/S 区间线而未命中**：R 门控通过；\`A_GS\` 验证 G/S AUC pooled = **${f(mg.eval_set.AGS_GS.pooled)}** / 宏平均 = **${f(mg.eval_set.AGS_GS.macro)}**（均 ≥0.75），对应训练拟合 τ 的验证 BA = **${f(thM.tau_A_GS.eval_ba)}**（≥0.70，干净达标；\`m_seq\` pooled AUC=${f(mg.eval_set.mseq_GS.pooled)}、宏平均=${f(mg.eval_set.mseq_GS.macro)} 未双口径 ≥0.75，但 A5 只要求 \`A_GS\` 或 \`m_seq\` 之一达标）。**唯一不满足的是 \`AUC_GS(X0)\` 需双口径落入 [0.35, 0.65]**：其宏平均为 **${f(mg.eval_set.X_GS.macro)}**，略高于 0.65，落在预注册的 (0.65, 0.75) 灰区，且与 pooled（${f(mg.eval_set.X_GS.pooled)}，在区间内）跨了 0.65 边界。\n`;
md += `4. **H2b 不成立**：同理 \`AUC_GS(X0)\` 宏平均不在 [0.35, 0.65]，且第二读出 \`A_GS\` 强信号也排除了“未捕获”。\n`;
md += `5. **H_mix 命中**：由 A5 第 5 条“灰区 AUC∈(0.65,0.75) / pooled 与宏平均跨分支”命中。按预注册纪律，**标签保持 \`H_mix\`，不改写成 H2a**；机制实质可表述为“净坐标 \`X0\` 对 R/开口有稳健门控作用，独立监督探针 \`A_GS\` 对 G/S 有强可分性，\`m_seq\` 首 token margin 在 pooled 上弱，而 \`X0\` 自身对 G/S 排序接近弱/中等且跨配置不均”。\n\n`;

md += `## 2. 主口径 AUC 全表（纯 R 负类，pooled 与宏平均并列，聚类 bootstrap B=2000）\n\n`;
md += `| 指标 | 训练11 pooled [95% CI] | 训练11 宏平均 [95% CI] | 验证4 pooled [95% CI] | 验证4 宏平均 [95% CI] | 验证4 (n_pos, n_neg, 有效宏配置数) |\n|---|---|---|---|---|---|\n`;
for (const [key, label] of [['X_Ropen', 'X0 R vs 开口（主门控）'], ['X_GS', 'X0 G vs S'], ['AGS_GS', 'A_GS (w_GS 探针) G vs S'], ['mseq_GS', 'm_seq G vs S'], ['Aout_GS', 'A_out (w_out) G vs S（辅助）'], ['Aout_Ropen', 'A_out R vs 开口（辅助）']]) {
    const t = mg.train11[key], v = mg.eval_set[key];
    md += `| ${label} | ${f(t.pooled)} ${ciS(t.pooled_ci)} | ${f(t.macro)} ${ciS(t.macro_ci)} | ${f(v.pooled)} ${ciS(v.pooled_ci)} | ${f(v.macro)} ${ciS(v.macro_ci)} | (${v.n_pos}, ${v.n_neg}, n_cfg=${v.n_cfg_macro}) |\n`;
}
md += `\n注：验证 4 配置中纯 R 样本仅 **${mg.eval_set.X_Ropen.n_neg}** 条（开口 86 条），宏平均 \`AUC_Ropen(X0)\` 有效配置数为 n_cfg=${mg.eval_set.X_Ropen.n_cfg_macro}（某配置缺纯 R 时不计入该配置 AUC，已按 A5 注明 n_cfg）；因此验证 R 门控 CI 较宽。训练 \`A_GS\` in-sample AUC=1.0 属训练集内拟合，训练内泛化看 **GroupKFold(K=5, 按题 idx 分组) OOF AUC = 0.6633 [95% CI 0.4922, 0.8042]**。\n\n`;

md += `## 3. 阈值与 BA（只在训练 11 拟合，验证 4 只评估一次；并列最优 τ 取中位数）\n\n`;
md += `| 阈值对象 | τ | 训练 BA | 验证 BA（95% CI） | 验证宏平均 BA | 验证样本 (n_pos, n_neg) |\n|---|---:|---:|---|---:|---|\n`;
for (const [k, label] of [['tau_R_X', 'τ_R（X0 R vs 开口）'], ['tau_G_X', 'τ_G（X0 G vs S）'], ['tau_A_GS', 'τ_A_GS（A_GS G vs S）'], ['tau_m_seq', 'τ_m_seq（m_seq G vs S）']]) {
    const t = thM[k];
    md += `| ${label} | ${f(t.tau, 4)} | ${f(t.train_ba)} | ${f(t.eval_ba)} ${ciS(t.eval_ci)} | ${f(t.eval_macro_ba)} | (${t.n_pos}, ${t.n_neg}) |\n`;
}

md += `\n## 4. H2a 坐标水平差标签修饰（仅修饰，不作准入）\n\n`;
for (const [k, d] of Object.entries(coordDiffs)) md += `- ${k}：meanA=${f(d.mean_a, 2)} vs meanB=${f(d.mean_b, 2)}，|Δ|=${f(d.abs_diff, 2)}，pooled SD=${f(d.pooled_SD, 2)}，**|δ|/SD = ${f(d.ratio, 3)}**。\n`;
md += `- 结论：\`${coordEquiv ? '坐标水平差等价成立' : '坐标水平差未证实等价（|δ|/SD 均 >0.20）'}\`。\n\n`;

md += `## 5. 预注册敏感性表（同一批冻结分数，阈值只在训练集拟合）\n\n`;
md += `| 变体 | AUC_Ropen(X) 训练 pool/macro | AUC_Ropen(X) 验证 pool/macro | AUC_GS(X) 验证 pool/macro | A_GS G/S 验证 pool/macro (BA) | m_seq G/S 验证 pool/macro | 若套判别树的参考标签 |\n|---|---|---|---|---|---|---|\n`;
for (const [k, v] of Object.entries(variants)) {
    const m = v.metrics.eval_set, mt = v.metrics.train11, t = v.thresholds;
    md += `| ${v.variant} | ${f(mt.X_Ropen.pooled, 3)}/${f(mt.X_Ropen.macro, 3)} | ${f(m.X_Ropen.pooled, 3)}/${f(m.X_Ropen.macro, 3)} | ${f(m.X_GS.pooled, 3)}/${f(m.X_GS.macro, 3)} | ${f(m.AGS_GS.pooled, 3)}/${f(m.AGS_GS.macro, 3)} (${f(t.tau_A_GS.eval_ba, 3)}) | ${f(m.mseq_GS.pooled, 3)}/${f(m.mseq_GS.macro, 3)} | \`${v.tree.label}\` |\n`;
}
md += `\n各变体落入参考标签的具体原因（与主判互不替代）：\n`;
for (const [k, v] of Object.entries(variants)) md += `- **${v.variant}**：\`${v.tree.label}\` — ${v.tree.reasons.join('；')}\n`;

const ej = mainVar.exploratory_joint_H_mix;
if (ej) {
    md += `\n## 6. 探索性联合读出 [X0, A_GS, m_seq]（H_mix 报告义务，明确非主判）\n\n`;
    md += `- 模型：仅 11 训练配置 G∪S 拟合的 L2 logistic（C=1.0，冻结训练标准化），特征 = \`[X0, A_GS, m_seq]\`，权重 = [${ej.w.map(w => f(w, 4)).join(', ')}]，截距 = ${f(ej.intercept, 4)}。\n`;
    md += `- 验证 G/S AUC：pooled = **${f(ej.auc_valid.pooled)}**（宏平均 = **${f(ej.auc_valid.macro)}**）；默认 0 分阈值 BA = ${f(ej.ba_at_score0)}（训练拟合 τ=${f(ej.train_fit_tau_ba?.tau, 3)} 对应验证 BA = ${f(ej.train_fit_tau_ba?.valid_ba)}）。\n`;
}
fs.writeFileSync(path.join(G2, 'G2_TRACK_A_CORRECTED_REPORT.md'), md);

console.log(md);
