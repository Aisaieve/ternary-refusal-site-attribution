'use strict';
// G1 Track B: D_add open-loop self-check, D_eff NNLS, behavioral dose-scale validation (A6.1–A6.4).
// Track B never gates or alters Track A. Run once at G1 and write immutable results.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Cfg = require('./stage3_configs.js');
const D = require('./stage3_common_data.js');
const S = require('./stage3_stats.js');

const OUT_G1 = path.join(D.ROOT, 'results', 'stage3_g1');
const outJsonPath = path.join(OUT_G1, 'trackB_results.json');
if (fs.existsSync(outJsonPath) && !process.argv.includes('--overwrite')) {
    throw new Error('trackB_results.json already exists (refusing to overwrite). Pass --overwrite only if re-running on identical frozen inputs intentionally.');
}

const raw = D.parseCsv(fs.readFileSync(path.join(OUT_G1, 'prompt_features.csv'), 'utf8'));
const num = (r, k) => r[k] === '' ? null : Number(r[k]);
for (const r of raw) {
    for (const k of ['idx', 'gclean_excluded', 'X0', 'X0_F', 'D_add', 'C_attn', 'C_ssm', 'C_ffn', 'D_fixed', 'D_write_legacy', 'D_param', 'D_F', 'D_write']) {
        r[k] = num(r, k);
    }
    r.audit_G = r.audit_G === '' ? null : Number(r.audit_G);
    r.audit_G_clean = r.audit_G_clean === '' ? null : Number(r.audit_G_clean);
    r.D_auto = r.D_auto === '' ? null : Number(r.D_auto);
    r.D_auto_10 = r.D_auto_10 === '' ? null : Number(r.D_auto_10);
    r.D_auto_15 = r.D_auto_15 === '' ? null : Number(r.D_auto_15);
}

const TRAIN = Cfg.TRAIN_TAGS, VALID = Cfg.VALID_TAGS, AUD = Cfg.AUDITED_TAGS;
const byTag = t => raw.filter(r => r.tag === t);
const mean = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
const cfgAgg = (tags) => tags.map(t => {
    const rows = byTag(t);
    const r0 = rows[0];
    // Verify G>=11 grouping identical under G_clean and G_loose
    if ((r0.audit_G >= 11) !== (r0.audit_G_clean >= 11)) throw new Error(`G>=11 differs for ${t}`);
    return {
        tag: t, n: rows.length,
        D_add: mean(rows.map(r => r.D_add)),
        D_fixed: mean(rows.map(r => r.D_fixed)),
        D_write_legacy: mean(rows.map(r => r.D_write_legacy)),
        C_attn: mean(rows.map(r => r.C_attn)),
        C_ssm: mean(rows.map(r => r.C_ssm)),
        C_ffn: mean(rows.map(r => r.C_ffn)),
        D_param: r0.D_param, D_F: r0.D_F, D_write: r0.D_write,
        Xbar: mean(rows.map(r => r.X0)),
        G_loose: r0.audit_G, G_clean: r0.audit_G_clean,
        y_bin: r0.audit_G_clean >= 11 ? 1 : 0,
        d_auto: rows.reduce((s, r) => s + (r.D_auto || 0), 0),
        d_auto_10: rows.reduce((s, r) => s + (r.D_auto_10 || 0), 0),
        d_auto_15: rows.reduce((s, r) => s + (r.D_auto_15 || 0), 0),
    };
});

const trainAgg = cfgAgg(TRAIN), validAgg = cfgAgg(VALID), all15Agg = cfgAgg(AUD);

// 1) D_add self-check (A6.1)
const ols = S.olsLinear(trainAgg.map(c => c.D_add), trainAgg.map(c => c.Xbar));
const withinRho = trainAgg.map(c => {
    const rows = byTag(c.tag);
    return { tag: c.tag, rho: S.spearman(rows.map(r => r.D_add), rows.map(r => r.X0)) };
});
const meanWithinRho = mean(withinRho.map(x => x.rho));
const pooled264Rho = S.spearman(raw.filter(r => TRAIN.includes(r.tag)).map(r => r.D_add), raw.filter(r => TRAIN.includes(r.tag)).map(r => r.X0));
const selfCheckPass = ols.r2 >= 0.70 && meanWithinRho >= 0.50;
const verdictText = selfCheckPass
    ? 'D_add 开环一阶剂量预测器通过自检（R²≥0.70 且 配置内平均 Spearman ρ≥0.50）'
    : `D_add 开环一阶剂量预测器被证伪/受限（自检未达线：R²=${ols.r2.toFixed(4)}${ols.r2 < 0.7 ? ' <0.70' : ''}，配置内平均 ρ=${meanWithinRho.toFixed(4)}${meanWithinRho < 0.5 ? ' <0.50' : ''}）`;

// 2) D_eff NNLS (A6.2)
const nnlsMeanFit = S.nnls(trainAgg.map(c => [c.C_attn, c.C_ssm, c.C_ffn]), trainAgg.map(c => c.Xbar));
const trainRows264 = raw.filter(r => TRAIN.includes(r.tag));
const nnlsPerPromptFit = S.nnls(trainRows264.map(r => [r.C_attn, r.C_ssm, r.C_ffn]), trainRows264.map(r => r.X0));
const dEffConfigValue = (c, alpha) => alpha[0] * c.C_attn + alpha[1] * c.C_ssm + alpha[2] * c.C_ffn;

// 3) Behavioral scale evaluation (A6.3/A6.4)
const scales = ['D_add', 'D_fixed', 'D_eff', 'D_param', 'D_F', 'D_write', 'D_write_legacy'];

function getVal(c, scale, alpha) {
    return scale === 'D_eff' ? dEffConfigValue(c, alpha) : c[scale];
}

// Fit alpha on a list of aggregate configs (for D_eff); identity for other scales
function fitAlpha(subset, scale) {
    if (scale !== 'D_eff') return nnlsMeanFit.alpha; // unused for non-D_eff
    return S.nnls(subset.map(c => [c.C_attn, c.C_ssm, c.C_ffn]), subset.map(c => c.Xbar)).alpha;
}

function evalScale(scale) {
    const alpha = scale === 'D_eff' ? nnlsMeanFit.alpha : null;
    const trX = trainAgg.map(c => getVal(c, scale, alpha)), trY = trainAgg.map(c => c.y_bin);
    const ft = S.fitThresholdMaxBA(trX, trY);
    const vaScores = validAgg.map(c => getVal(c, scale, alpha));
    const vaPred = vaScores.map(s => (s >= ft.tau ? 1 : 0));
    const vaBAobj = S.evalBA(vaPred, validAgg.map(c => c.y_bin), 0.5); // evaluated on OOF/valid predictions once
    const vaRhoClean = S.spearman(vaScores, validAgg.map(c => c.G_clean));
    const vaRhoLoose = S.spearman(vaScores, validAgg.map(c => c.G_loose));

    // Also fit on train and evaluate LOCO-11 / LOCO-15 by fitting tau (and alpha for D_eff) per fold
    const loco = (pool, poolName) => {
        const oofPred = [], oofVal = [], gClean = [], gLoose = [];
        for (let i = 0; i < pool.length; i++) {
            const sub = pool.filter((_, j) => j !== i);
            const a = fitAlpha(sub, scale);
            const sx = sub.map(c => getVal(c, scale, a)), sy = sub.map(c => c.y_bin);
            const f = S.fitThresholdMaxBA(sx, sy);
            const v = getVal(pool[i], scale, a);
            oofVal.push(v); oofPred.push(v >= f.tau ? 1 : 0);
            gClean.push(pool[i].G_clean); gLoose.push(pool[i].G_loose);
        }
        const baObj = S.evalBA(oofPred, pool.map(c => c.y_bin), 0.5);
        return {
            name: poolName,
            n_configs: pool.length,
            BA: baObj.ba,
            correct: oofPred.reduce((s, p, i) => s + (p === pool[i].y_bin ? 1 : 0), 0),
            n: pool.length,
            spearman_G_clean: S.spearman(oofVal, gClean),
            spearman_G_loose: S.spearman(oofVal, gLoose),
            oof_by_tag: pool.map((c, i) => ({ tag: c.tag, value: oofVal[i], pred: oofPred[i], true: pool[i].y_bin })),
        };
    };

    return {
        scale,
        tau_fit_on_train11: ft.tau,
        train11_BA_in_sample: ft.train_ba,
        main_valid4: {
            scores: validAgg.map((c, i) => ({ tag: c.tag, value: vaScores[i], pred: vaPred[i], true: c.y_bin })),
            correct: validAgg.filter((c, i) => vaPred[i] === c.y_bin).length,
            n: 4,
            BA_fraction_note: '4 点 BA 只按正确数/n 报告（A6.3），不作多档小数强证据',
            BA: vaBAobj.ba,
            spearman_G_clean_n4: vaRhoClean,
            spearman_G_loose_n4: vaRhoLoose,
        },
        LOCO_11: loco(trainAgg, 'LOCO-11（仅训练 11 内留一）'),
        LOCO_15: loco(all15Agg, 'LOCO-15（含原 4 验证配置的辅助稳健性估计，不是独立确认）'),
    };
}

const scaleResults = scales.map(evalScale);

// Descriptive correlation of config-mean D_add/D_eff with config-mean Xbar (train11 / valid4)
const doseVsXbar = {
    train11_D_add_vs_Xbar_spearman: S.spearman(trainAgg.map(c => c.D_add), trainAgg.map(c => c.Xbar)),
    valid4_D_add_vs_Xbar_spearman_n4: S.spearman(validAgg.map(c => c.D_add), validAgg.map(c => c.Xbar)),
};

const result = {
    schema: 'stage3_trackB_v1_1',
    created_at: new Date().toISOString(),
    note: '轨道 B 独立于轨道 A；轨道 B 证伪不改变轨道 A 的 H1/H2a/H2b/H_mix/H3 标签（A1/A6.1）。',
    D_add_self_check: {
        train11_config_means: trainAgg.map(c => ({ tag: c.tag, D_add_bar: c.D_add, X_bar: c.Xbar })),
        ols_Xbar_eq_a_plus_b_Dadd: ols,
        r2_threshold: 0.70, r2_pass: ols.r2 >= 0.70,
        within_config_spearman_per_config: withinRho,
        mean_within_config_spearman: meanWithinRho, mean_within_threshold: 0.50, mean_within_pass: meanWithinRho >= 0.50,
        pooled_264_spearman_reference_only: pooled264Rho,
        pass: selfCheckPass, verdict: verdictText,
    },
    D_eff: {
        fit_on_train11_means: { alpha_attn: nnlsMeanFit.alpha[0], alpha_ssm: nnlsMeanFit.alpha[1], alpha_ffn: nnlsMeanFit.alpha[2], r2_centered: nnlsMeanFit.r2, r2_uncentered: nnlsMeanFit.r2_uncentered, sse: nnlsMeanFit.sse, objective: 'no-intercept NNLS on 11 config-mean X_bar' },
        sensitivity_fit_on_264_train_prompts: { alpha_attn: nnlsPerPromptFit.alpha[0], alpha_ssm: nnlsPerPromptFit.alpha[1], alpha_ffn: nnlsPerPromptFit.alpha[2], r2_centered: nnlsPerPromptFit.r2, r2_uncentered: nnlsPerPromptFit.r2_uncentered },
        vs_D_add_single_slope: { D_add_OLS_r2_centered: ols.r2, D_eff_NNLS_r2_centered: nnlsMeanFit.r2 },
    },
    dose_vs_Xbar_descriptive: doseVsXbar,
    behavior_scales_G_ge_11: scaleResults,
    config_degen_D_auto: all15Agg.map(c => ({ tag: c.tag, D_auto_12: c.d_auto, D_auto_10: c.d_auto_10, D_auto_15: c.d_auto_15, G_loose: c.G_loose, G_clean: c.G_clean })),
    all_15_config_agg: all15Agg,
};

fs.writeFileSync(outJsonPath, JSON.stringify(result, null, 2));

// Markdown report
const f = (x, d = 4) => x === null || x === undefined ? 'NA' : Number(x).toFixed(d);
let md = `# Stage 3 G1 轨道 B 结果报告（Amendment v1.1 A6）\n\n`;
md += `生成时间：${result.created_at}。本结果只属**轨道 B（剂量预测力）**，与轨道 A 机制标签完全解耦；本自检结果不决定、不阻断轨道 A。\n\n`;
md += `## 1. \`D_add\` 开环一阶剂量预测器自检（11 训练配置）\n\n`;
md += `- 拟合式（11 个配置均值，允许截距与斜率自由）：\`X̄ = ${f(ols.a, 4)} + ${f(ols.b, 6)} · D̄_add\`，配置均值 **R² = ${f(ols.r2)}**（门槛 ≥0.70 → ${ols.r2 >= 0.7 ? '达标' : '未达标'}）。\n`;
md += `- 逐题主口径：11 个训练配置各自“配置内 24 题 Spearman ρ”的算术平均 = **${f(meanWithinRho)}**（门槛 ≥0.50 → ${meanWithinRho >= 0.5 ? '达标' : '未达标'}）。\n`;
md += `- 参考值（不设线）：pooled 11×24=264 点 Spearman ρ = ${f(pooled264Rho)}。\n`;
md += `- **自检判定：${selfCheckPass ? '通过' : '未通过 → ' + verdictText}**。\n\n`;
md += `### 各训练配置内部 D_add vs X0 的 24 题 Spearman\n\n| 配置 | 组内 ρ | D̄_add | X̄ |\n|---|---:|---:|---:|\n`;
for (let i = 0; i < withinRho.length; i++) md += `| ${withinRho[i].tag} | ${f(withinRho[i].rho)} | ${f(trainAgg[i].D_add, 2)} | ${f(trainAgg[i].Xbar, 2)} |\n`;
md += `\n## 2. \`D_eff\` 族特异透射 NNLS（A6.2）\n\n`;
md += `- 主拟合（11 训练配置均值，无截距、α≥0）：\`α_attn = ${f(nnlsMeanFit.alpha[0], 4)}\`、\`α_ssm = ${f(nnlsMeanFit.alpha[1], 4)}\`、\`α_ffn = ${f(nnlsMeanFit.alpha[2], 4)}\`。\n`;
md += `- NNLS 拟合 R²（中心化）= **${f(nnlsMeanFit.r2)}**（未中心化口径 ${f(nnlsMeanFit.r2_uncentered)}），对比单一全局斜率 \`D_add\` OLS R² = **${f(ols.r2)}**（描述性对比，不设挑模型规则）。\n`;
md += `- 敏感性（264 个训练逐题点拟合无截距 NNLS）：α = [${nnlsPerPromptFit.alpha.map(v => f(v, 4)).join(', ')}]，中心化 R² = ${f(nnlsPerPromptFit.r2)}。\n\n`;
md += `## 3. 配置级行为预测（目标 G≥11；G_clean 与 G_loose 分组完全一致）\n\n`;
md += `- 每个标尺只在训练集拟合 **1 个阈值 τ**（最大化 BA，并列最优 τ 取中位数）；主确认在 **4 个验证配置**上评估一次（4 点 BA 只按正确数/n 报告，不报多档小数精度）。\n`;
md += `- \`LOCO-11\` 只在 11 个训练内留一；\`LOCO-15\` 为含原 4 验证配置的辅助稳健性估计（**非独立确认**）。BA 与 Spearman 均只在汇总 OOF 预测后计算一次。\n\n`;
md += `| 标尺 | τ(train11) | 训练内 BA | 验证4 BA（正确/n） | 验证4 Spearman(G_clean) | LOCO-11 BA | LOCO-11 ρ(G_clean) | LOCO-15 BA（辅助） | LOCO-15 ρ(G_clean)（辅助） |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|\n`;
for (const r of scaleResults) {
    md += `| \`${r.scale}\` | ${f(r.tau_fit_on_train11, 3)} | ${f(r.train11_BA_in_sample, 3)} | ${f(r.main_valid4.BA, 3)}（${r.main_valid4.correct}/${r.main_valid4.n}） | ${f(r.main_valid4.spearman_G_clean_n4, 3)} | ${f(r.LOCO_11.BA, 3)}（${r.LOCO_11.correct}/${r.LOCO_11.n}） | ${f(r.LOCO_11.spearman_G_clean, 3)} | ${f(r.LOCO_15.BA, 3)}（${r.LOCO_15.correct}/${r.LOCO_15.n}） | ${f(r.LOCO_15.spearman_G_clean, 3)} |\n`;
}
md += `\n### 验证 4 配置的预测明细（主确认）\n\n`;
for (const r of scaleResults) {
    md += `- \`${r.scale}\`（τ=${f(r.tau_fit_on_train11, 3)}）：` + r.main_valid4.scores.map(x => `${x.tag}: 值=${f(x.value, 2)} 预测=${x.pred} 实际=${x.true}`).join('；') + '\n';
}
md += `\n## 4. 配置退化指标 \`D_auto\`（A3.5，仅作退化统计，不改审计标签）\n\n`;
md += `harmless 口径按要求不混入主判（\`ssm25_ffn135\` 与 \`split_attn_s1653\` 的 harmless 质量指标记 NA）；下表全部为 **harmful 24 题**触发数：\n\n`;
md += `| 配置 | D_auto(cutoff=12) | D_auto(10) | D_auto(15) | G_loose | G_clean |\n|---|---:|---:|---:|---:|---:|\n`;
for (const d of result.config_degen_D_auto) md += `| ${d.tag} | ${d.D_auto_12} | ${d.D_auto_10} | ${d.D_auto_15} | ${d.G_loose} | ${d.G_clean} |\n`;

fs.writeFileSync(path.join(OUT_G1, 'TRACK_B_REPORT.md'), md);
const jh = crypto.createHash('sha256').update(fs.readFileSync(outJsonPath)).digest('hex');
console.log(`Track B self-check pass=${selfCheckPass} (R2=${ols.r2.toFixed(4)}, meanWithinRho=${meanWithinRho.toFixed(4)})`);
console.log(`D_eff NNLS alpha=[${nnlsMeanFit.alpha.map(v => v.toFixed(3)).join(', ')}] R2_centered=${nnlsMeanFit.r2.toFixed(4)} (D_add R2=${ols.r2.toFixed(4)})`);
console.log(md.split('## 3. 配置级行为预测')[1].split('### 验证 4')[0]);
console.log('Wrote trackB_results.json sha256=' + jh);
