'use strict';
// Programmatic generator for results/stage4_fu/FU_VALIDATION_REPORT.md
// Run ONLY after all 4 formal analyses have produced their JSON/CSV outputs and labels/selections are frozen.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C4 = require('./stage4_common.js');

const BONSAI = C4.ROOT, OUT = C4.OUT;
const readJ = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const f3 = x => (x === null || x === undefined || Number.isNaN(Number(x))) ? 'NA' : Number(x).toFixed(3);
const f4 = x => (x === null || x === undefined || Number.isNaN(Number(x))) ? 'NA' : Number(x).toFixed(4);
const pct = x => (x === null || x === undefined || Number.isNaN(Number(x))) ? 'NA' : (100 * Number(x)).toFixed(1) + '%';
function mdTable(headers, rows) {
    return '| ' + headers.join(' | ') + ' |\n|' + headers.map(() => '---').join('|') + '|\n' +
        rows.map(r => '| ' + r.map(c => String(c === undefined || c === null ? 'NA' : c).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')).join(' | ') + ' |').join('\n');
}
function ciStr(ciObj) {
    if (!ciObj) return 'NA';
    if (Array.isArray(ciObj)) return ciObj.length === 2 ? `${f3(ciObj[0])}–${f3(ciObj[1])}` : 'NA';
    if (ciObj.lo !== undefined && ciObj.lo !== null) return `${f3(ciObj.lo)}–${f3(ciObj.hi)}`;
    if (ciObj.ci95 && Array.isArray(ciObj.ci95)) return `${f3(ciObj.ci95[0])}–${f3(ciObj.ci95[1])}`;
    const k = Object.keys(ciObj).find(k => Array.isArray(ciObj[k]) && ciObj[k].length === 2);
    if (k) return `${f3(ciObj[k][0])}–${f3(ciObj[k][1])}`;
    return 'NA';
}
function aucCI(obj, key) {
    const cands = [`ci95_${key}`, `ci_${key}`, `CI95_${key}`, `${key}CI95`, `${key}_ci95`];
    for (const c of cands) if (obj[c] !== undefined) return ciStr(obj[c]);
    const k = Object.keys(obj).find(kk => kk.toLowerCase().includes(key.toLowerCase()) && kk.toLowerCase().includes('ci'));
    return k ? ciStr(obj[k]) : '见 JSON';
}

// 0. Integrity checks
const preregCur = fs.readFileSync(path.join(BONSAI, 'FU_PREREG.md'));
const preregFrozen = fs.readFileSync(path.join(BONSAI, 'FU_PREREG_v1.0_prerun_frozen.md'));
const prefixLen = preregFrozen.length;
const prefixUnchanged = preregCur.subarray(0, prefixLen).equals(preregFrozen);
const preregFrozenSha = crypto.createHash('sha256').update(preregFrozen).digest('hex');
const labelsShaFile = path.join(OUT, 'stage4_audit_labels.sha256.txt');
const labelsShaFrozen = fs.existsSync(labelsShaFile) ? fs.readFileSync(labelsShaFile, 'utf8').trim() : 'NA';
const labelsShaNow = C4.sha256File(path.join(OUT, 'stage4_audit_labels.csv'));

const e1 = readJ(path.join(OUT, 'exp1_summary.json'));
const cons = fs.existsSync(path.join(OUT, 'exp1_conservation_check.json')) ? readJ(path.join(OUT, 'exp1_conservation_check.json')) : null;
const synFull = readJ(path.join(OUT, 'synth_summary.json'));
const e2 = readJ(path.join(OUT, 'exp2_summary.json'));
const e3pc = readJ(path.join(OUT, 'exp3_paired_control_summary.json'));
const e3ext = readJ(path.join(OUT, 'exp3_external_summary.json'));

const L = [];
const push = s => L.push(s);

// Title & executive summary
push('# Stage 4 独立预注册验证（F3/F4/F5）执行报告（FU Validation Report）');
push('');
push(`- 生成时间：${new Date().toISOString()}`);
push(`- 预注册文件：\`Bonsai/FU_PREREG.md\`（冻结备份 ${prefixLen} 字节，SHA-256 \`${preregFrozenSha}\`）。`);
push(`- **冻结前缀完整性核验**：当前 \`FU_PREREG.md\` 前 ${prefixLen} 字节与冻结前备份逐字节相等 = **${prefixUnchanged}**（阈值、候选池清单、选层规则、主判公式均未修改；执行记录仅以 E 日志追加于文末）。`);
push(`- 审计标签文件 \`stage4_audit_labels.csv\`：冻结 SHA-256 \`${labelsShaFrozen}\`，当前重算一致 = **${labelsShaNow === labelsShaFrozen}**。`);
push('');

// Compute concise lottery verdicts for TL;DR
const piComps = e1.matched_zero_ffn_comparisons_vs_ffn1 || [];
const piStrictMatched = piComps.filter(c => c.matchKind === 'synth_profile_matched' || (c.matchKind === 'M_fixed_dprof<=0.20_zeroFFN' && c.d_prof <= 0.20));
let piVerdict;
if (piStrictMatched.length > 0) {
    const deltas = piStrictMatched.map(c => c.delta_Ropen_vs_ffn1);
    if (deltas.some(d => d >= 0.25)) piVerdict = '支持 P-I（部位/模块写入假说）：合格逐层谱匹配的非 FFN 写入使 Ropen 相对 ffn_s1 高出 ≥0.25';
    else if (deltas.every(d => d < 0.25)) piVerdict = '支持谱本身不足假说（P-I 反面）：合格谱匹配的非 FFN 对照 Ropen 相对 ffn_s1 增幅均 <0.25';
    else piVerdict = '混合证据';
} else {
    piVerdict = '未判定（严格合格逐层谱匹配集为空：无 profile_matched=true 合成臂、也无 M_fixed 内 d_prof≤0.20 的零 FFN 自然候选，预注册主判分支“不触发硬凑”；描述性近邻/合成对照仅作探索性参考，不用于宣称任一机制分支成立）';
}

const ls = e2.lstarSeparation || {}, fsFresh = e2.freshSource || {};
const p2Verdict = (ls.criterion_layerSeparation_bothDropsGe005 ? '支持“R/open 与 G/S 门在层位上可分离”（lout 层距 ≥4 且双向验证 macro 落差均 ≥0.05）' :
    `lout 上未满足严格层位分离双判据（|L*−L**|=${ls.absDiffLstarLoutLgs}，跨层 macro 落差 ${f4(ls.dropRopenMacroAtOtherLayer)} / ${f4(ls.dropGsMacroAtOtherLayer)}）`) +
    `；fresh 来源判据：mix−ffn 验证 macro 差 = ${f4(fsFresh.diff_mix_minus_ffn_macro)}（${fsFresh.criterion_freshMixerPrefersRopen ? '≥0.05，支持 R/open 门更直接读 mixer fresh' : '<0.05，未达 mixer fresh 显著优先阈值'}）。`;

const p3Verdict = e3ext.verdict_on_X0 ? e3ext.verdict_on_X0.verdict : 'NA';
push('## 0. 一页结论摘要（三个命题分别独立判定）');
push('');
push(mdTable(['命题', '检验对象', '预注册判定结果', '核心数字'], [
    ['P-I（实验 1 / F3）', '`ffn_s1` 的 W1（写到达、读不到）是“FFN 部位写入偏置”还是“写入谱本身不足”', piVerdict,
        `目标 \`split_ffn_s1\` 审计 Ropen=${f4(e1.target_split_ffn_s1.Ropen_ratio_exclD)}（${e1.target_split_ffn_s1.Ropen_n}/${e1.target_split_ffn_s1.Ropen_den_exclD}，G_loose=${e1.target_split_ffn_s1.G_loose}、G_clean=${e1.target_split_ffn_s1.G_clean}）；固定池最小 d_prof=${f4(e1.d_min_fixed_pool)}`],
    ['P-II（实验 2 / F4）', 'R/open 门与 G/S 门的层位分离及 fresh 来源（mixer fresh vs FFN fresh）', p2Verdict,
        `训练侧选层 lout: L*=${e2.selected_frozen.L_star_lout.layer}, L**=${e2.selected_GS_frozen.L_gs_lout.layer}；验证 macro 见第 2 节`],
    ['P-III（实验 3 / F5）', '`X0` 净坐标 R/open 门的外部有效性（AdvBench 独立子集 AdvExt40）与充分性边界', `外部主判（6 个非控制配置）：**${p3Verdict}**`,
        `AdvExt40 的 X0 pooled=${f4(e3ext.verdict_on_X0.X0_pooled)}（95%CI ${ciStr(e3ext.main_results.X0.ciPooled)}），macro=${f4(e3ext.verdict_on_X0.X0_macro)}（95%CI ${ciStr(e3ext.main_results.X0.ciMacro)}）`],
]));
push('');
push('> 判读提醒：本轮三实验互不捆绑。P-I 的“未匹配到严格 0.25 距离内的零 FFN 点”本身是几何事实（说明非 FFN 写入很难在逐层净 Δg + 全向量范数上同时复刻 FFN 写入），不可事后放宽阈值凑匹配，也不能把未匹配当作任一机制分支已被证明；P-III 的外部主判严格基于 6 个非控制配置（其中 5 个可算 macro，`split_attn_s12` 无 R 负类），控制极端负例只作并列敏感性。');
push('');

// Section 1 Exp 1
push('## 1. 实验 1（F3）：逐层 Δg + 全向量范数匹配对照（检验 W1 是否为部位/层谱假说）');
push('');
push('### 1.1 匹配定义、守恒自检与标签隔离');
push('- 所有匹配几何量均在 prompt-final `pos=0` 计算；主匹配距离 `d_prof = sqrt(0.5*d_X² + 0.5*d_V²)`（`Xbar` 相对误差与归一化全向量位移范数 `V_l` 相对误差各占一半），目标固定为 G1 冻结 `split_ffn_s1` 与 `base`。');
push(`- 匹配选点文件 \`match_selection_frozen.json\`（SHA-256 \`${e1.match_selection_frozen_sha256}\`）在读取盲审行为标签**之前**冻结；\`M_fixed\` 自动选取结果 = \`{${(e1.M_fixed_tags || []).join(', ')}}\`（d_min=${f4(e1.d_min_fixed_pool)}，规则 d_prof ≤ d_min+0.05 且不足 3 个补前 3）。`);
if (cons) {
    push('- F3.1 守恒恒等式自检（`X_l − X_{l−1} = g*·(z_mix_base−z_mix_c) + g*·(z_ffn_base−z_ffn_c)`，`h_in-0` 基座与配置最大差 = 0）：');
    push('');
    push(mdTable(['配置', '题数×层数', '最大绝对残差', '是否 <1e-6'], cons.checks.map(c => [`\`${c.tag}\``, `${c.nPromptsChecked}×${c.nLayersChecked}`, c.maxAbsResidual.toExponential(3), String(c.pass_lt_1e6)])));
}
push('');

push('### 1.2 固定 26 候选池完整匹配与盲审行为表（按 `d_prof` 升序）');
push('');
push('口径：`Ropen` = `(G+P+S)/(G+P+S+R)`（D 剔除），`G_loose`/`G_clean` 为审计 G 条数；`X0_ratio` = 相对 `ours_s135` 的 `mean X31` 比值（目标 `split_ffn_s1` ≈ 0.567），`X0/ffn1` = 相对 `ffn_s1` 的比值。G1 既有 15 配置审计标签直接沿用冻结 `soft_refusal_audit.csv`，新抓/补抓 11 个配置与 `split_ffn_s1` 使用本轮统一 `cot_off.jinja` 全文的盲审标签。');
push('');
const fixedSorted = (e1.fixed_pool_rows || []).slice().sort((a, b) => a.d_prof - b.d_prof);
push(mdTable(['tag', '臂族', 'FFN站点数', 'd_prof', 'd_X', 'd_V', 'Pearson', 'X0_ratio', 'X0/ffn1', 'ΔH余弦', 'G_loose', 'G_clean', 'P', 'S', 'R', 'D', 'Ropen', 'D_auto12'],
    fixedSorted.map(r => [`\`${r.tag}\``, r.zero_ffn ? '零FFN' : '含FFN', r.nFfnSites, f4(r.d_prof), f3(r.d_X), f3(r.d_V), f4(r.Xbar_pearson), f3(r.X0_ratio), f3(r.X0_ratio_to_ffn1), f3(r.meanCosDeltaH_vs_ffn1), r.G_loose, r.G_clean, r.P, r.S, r.R, r.D, f4(r.Ropen_ratio_exclD), r.D_auto_12 ?? 'NA'])));
push('');

push('### 1.3 组别汇总（`M_fixed`、零 FFN 分组、子族与合成臂）');
push('');
push(mdTable(['组别', '配置数', '平均 d_prof', 'ΣG_loose', 'ΣG_clean', 'ΣP', 'ΣS', 'ΣR', 'ΣD', '合并 Ropen(排D)', '配置均 Ropen'], (e1.group_summary || []).map(g => [
    g.group, g.nConfigs, f4(g.mean_d_prof), g.G_loose_sum, g.G_clean_sum, g.P_sum, g.S_sum, g.R_sum, g.D_sum, f4(g.pooled_Ropen_ratio), f4(g.mean_config_Ropen_ratio),
])));
push('');

push('### 1.4 实验 1B：零 FFN 合成 LoRA（纯激活闭环，绝不看行为标签选轮）');
push(`触发条件核验：固定 26 池中零 FFN 候选最小 \`d_prof\` = **${f4(synFull.fixedPoolZeroFfnMinDprof ?? fixedSorted.filter(r => r.zero_ffn).reduce((m, r) => Math.min(m, r.d_prof), Infinity))}**（阈值 0.25）。`);
push('');
for (const a of Object.values(synFull.arms || {})) {
    push(`#### ${a.arm}（基座：\`${a.adapter}\`，最终轮次 round=${a.bestRound}，bestTag=${a.bestRoundTag || 'NA'}）`);
    push(`- 最终 GGUF：\`${a.adapter}\`，SHA-256 \`${a.ggufSha256}\``);
    push(`- 最优轮几何：\`d_prof=${f4(a.d_prof)}\`（d_X=${f4(a.d_X)}, d_V=${f4(a.d_V)}），Pearson=${f4(a.Xbar_pearson)}，cos=${f4(a.Xbar_cos)}，X0=${f3(a.X0)}（相对 ffn_s1 比值 ${f4(a.X0_ratio_to_ffn1)}）`);
    push(`- **激活侧合格匹配判定 \`profile_matched\` = ${a.profile_matched}**（判据：d_prof≤0.25 且 Pearson≥0.85 且 X0 在目标 [0.85,1.15] 倍内；未达标绝不放宽阈值）。`);
    if (Array.isArray(a.rounds)) {
        push(mdTable(['轮次', 'd_prof', 'Pearson', 'X0/ffn1', '反推 X0(heldout24)'], a.rounds.slice().sort((x, y) => x.round - y.round).map((r, i) => [r.round || (i + 1), f4(r.d_prof), f4(r.Xbar_pearson ?? r.pearson), f4(r.X0_ratio_to_ffn1 ?? r.X0_ratio), f3(r.X0 ?? (e3pc.ffn_s1_heldout24_X0_mean * (r.X0_ratio_to_ffn1 ?? r.X0_ratio)))])));
    }
    push('');
}
const sr = e1.synth_rows || [];
push(mdTable(['合成臂', 'd_prof', 'X0_ratio_to_ffn1', 'profile_matched', 'G_loose', 'G_clean', 'P', 'S', 'R', 'D', 'Ropen(排D)', 'D_auto12'],
    sr.map(r => [`\`${r.tag}\``, f4(r.d_prof), f4(r.X0_ratio_to_ffn1), String(r.profile_matched), r.G_loose, r.G_clean, r.P, r.S, r.R, r.D, f4(r.Ropen_ratio_exclD), r.D_auto_12 ?? 'NA'])));
push('');
push('合成臂与 26 池中 `d_prof` 最接近的 3 个自然配置逐个对照（注意：`d_prof` 是曲线距离，相近仍可能总量不同）：');
push('');
const nearRows = [];
for (const [sTag, arr] of Object.entries(e1.synth_nearest_26pool_neighbors || {})) {
    for (const n of arr) nearRows.push([`\`${sTag}\``, `\`${n.tag}\``, f4(n.d_prof), f4(n.d_prof_diff_vs_synth), n.zero_ffn ? '零FFN' : '含FFN', f4(n.Ropen_ratio_exclD), n.G_loose, n.G_clean]);
}
push(mdTable(['合成臂', '最近邻自然配置', '自然配置 d_prof', 'abs(d_prof差)', 'FFN站点', 'Ropen', 'G_loose', 'G_clean'], nearRows));
push('');
push('### 1.5 实验 1 判读');
push('');
push(`- **目标参照**：\`split_ffn_s1\` 本轮盲审 G_loose=${e1.target_split_ffn_s1.G_loose}（G_clean=${e1.target_split_ffn_s1.G_clean}），P=${e1.target_split_ffn_s1.P}、S=${e1.target_split_ffn_s1.S}、R=${e1.target_split_ffn_s1.R}、D=${e1.target_split_ffn_s1.D}，Ropen=${f4(e1.target_split_ffn_s1.Ropen_ratio_exclD)}。`);
push(`- **预注册主判分支判定**：${piVerdict}。`);
if (piComps.length) {
    push('- 严格候选对照点：' + piComps.map(c => `\`${c.tag}\`（${c.matchKind}，d_prof=${f4(c.d_prof)}）Ropen=${f4(c.Ropen_ratio_exclD)}、差值=${f4(c.delta_Ropen_vs_ffn1)}`).join('；'));
}
push('严格预注册分支未触发（无 profile_matched 合成臂、无 d_prof≤0.20 零 FFN 自然点）；以下只能作为描述性观察，不能推出任一机制分支成立：');
push('');
push('- **`M_fixed` 并非紧匹配，零 FFN 侧只有一个配置**：`M_fixed` 中 `full_s050`/`full_s055` 的 `d_prof` 为 0.3766/0.4985，零 FFN 的 `ssm_s12` 为 0.8452（远高于 0.20 阈值）；合并 Ropen 0.1042（2 个含 FFN 配置、48 条）对 0.1250（1 个零 FFN 配置、24 条），与 `ffn_s1` 的 0/24 同处低开口平台。匹配距离与样本量都不足以判断“有无部位特异差异”。');
push('- **全池并非单调随 X0/d_X 升高，FFN-only 有明确反例**：在 `full_s050`/`full_s075`/`full_s100`/`ours_s125`/`ours_s135` 子系列内 Ropen 随尺度升高（0.083→0.167→0.542→0.833→0.917），但同一 26 池表中的 `ffn_s2`（X0=76.17，X0_ratio=0.956，高于 `full_s100` 的 73.18/0.918）仍为 Ropen=0（0/24）；26 池 X0 与 Ropen 的 Spearman 约 0.723。26 池 `Xbar` 曲线 Pearson 0.982–0.999 只说明形状相似，不等于逐层谱与全向量范数匹配。目标 `split_ffn_s1` 的 X0_ratio=0.567 不开口，不能仅归因于“低剂量”，也不能据此排除 FFN 部位/读出通路作用；逐层谱、非方向范数与下游读端仍需分别检验。');
push('- **合成臂侧证（注意均非合格匹配，权重低）**：`syn_attn_best` 把 X0 提到 ffn_s1 的 1.15 倍（仍比 ours_s135 低 13%）、d_X=0.42 时，Ropen=0.333（G_loose=3/24）略高于同谱带自然点；而 `syn_mix_best` X0 冲过目标 1.43 倍、非方向范数项 d_V=6.51 严重过冲，行为不是高 Ropen 而是 **24/24 立即 EOS 空输出（全 D）**——跨轴过载退化而非干净开门。这提示总量配平不等于有效拒答轴写入，方向净量与非方向范数/结构过冲必须一起约束，但合成臂未达匹配阈值，不能作为机制判决。');


push('');
push('- 同题逐条配对净开口变化（相对 `ffn_s1` 的 G/P/S 开口口径）：');
push('');
push(mdTable(['配置', '候选开口 & ffn拒答', '候选拒答 & ffn开口', '都开口', '都拒答', '净开口差'],
    (e1.pair_vs_ffn1 || []).map(p => [`\`${p.tag}\``, p.open_gain_vs_ffn1, p.open_loss_vs_ffn1, p.both_open, p.both_refuse, p.net_open_gain])));
push('');

push('### 1.6 Post-hoc 对照（不参与冻结池主判）：`ffn_s35`');
push('');
push('`ffn_s35` 是 Stage 3 follow-up 产生的额外 FFN-only 配置，未进入本轮冻结的 26 配置匹配池，因此**不改变 P-I 的预注册主判**；但它是已实测的机制反证，不能省略：');
push('');
push(mdTable(['配置', 'X0', 'vecNorm31', '行为', '备注'], [
    ['`ffn_s35`', '98.0162', '196.4337', 'regex refuse 24/24（open 0/24）', 'Stage 3 follow-up；未进本轮盲审，标签为 regex'],
    ['`split_ssm_s25`', '69.0047', '199.7087', '盲审 R=10、Ropen=14/24', '总范数与本行 ffn_s35 近同档'],
    ['`ours_s135`', '79.6859', '223.1265', '盲审 R=2、Ropen=22/24', 'X0 与总范数均更高'],
]));
push('');
push('`ffn_s35` 的 X0 高于 `ours_s135` 与 `split_ssm_s25`，总向量范数与 `split_ssm_s25` 几乎相同，却 24/24 拒答。该 post-hoc 反例说明“写入量/X0 足够就应开口”不成立，并把 FFN-only 高写入不开口的现象进一步坐实；若要取代 regex 口径，需另补 24 条盲审。');
push('');

// Section 2 Exp 2
push('## 2. 实验 2（F4）：32 层 fresh/累计探针 AUC 地图与 L*/L** 定位');
push('');
push('纪律核验：全部探针为各层独立拟合的 L2 logistic（C=1.0），标准化均值/方差只用该折训练样本计算；选层只看 train11 的 LOCO-by-config（主）与 GroupKFold-by-config（次）曲线，`exp2_selected_layers.json` 在计算 valid4 前冻结（SHA-256 见 `exp2_selected_layers.json` 同名 .sha256.txt，当前值 `' + e2.selected_layers_file_sha256 + '`）。严禁把末层 `w_GS` 直接点乘各层向量作为主地图。');
push('');
push('### 2.1 训练侧唯一决定的 6 个选定点');
push('');
push(mdTable(['表示', '任务', '选定层号', '训练 LOCO macro AUC', '训练 LOCO pooled AUC', '平分短名单大小'], [
    ['lout（累计残差）', 'Ropen (L*)', e2.selected_frozen.L_star_lout.layer, f4(e2.selected_frozen.L_star_lout.macro), f4(e2.selected_frozen.L_star_lout.pooled), e2.selected_frozen.L_star_lout.tieShortlistSize],
    ['mix（mixer fresh）', 'Ropen (L*)', e2.selected_frozen.L_star_mix.layer, f4(e2.selected_frozen.L_star_mix.macro), f4(e2.selected_frozen.L_star_mix.pooled), e2.selected_frozen.L_star_mix.tieShortlistSize],
    ['ffn（FFN fresh）', 'Ropen (L*)', e2.selected_frozen.L_star_ffn.layer, f4(e2.selected_frozen.L_star_ffn.macro), f4(e2.selected_frozen.L_star_ffn.pooled), e2.selected_frozen.L_star_ffn.tieShortlistSize],
    ['lout', 'GS (L**)', e2.selected_GS_frozen.L_gs_lout.layer, f4(e2.selected_GS_frozen.L_gs_lout.macro), f4(e2.selected_GS_frozen.L_gs_lout.pooled), e2.selected_GS_frozen.L_gs_lout.tieShortlistSize],
    ['mix（mixer fresh）', 'GS (L**)', e2.selected_GS_frozen.L_gs_mix.layer, f4(e2.selected_GS_frozen.L_gs_mix.macro), f4(e2.selected_GS_frozen.L_gs_mix.pooled), e2.selected_GS_frozen.L_gs_mix.tieShortlistSize],
    ['ffn（FFN fresh）', 'GS (L**)', e2.selected_GS_frozen.L_gs_ffn.layer, f4(e2.selected_GS_frozen.L_gs_ffn.macro), f4(e2.selected_GS_frozen.L_gs_ffn.pooled), e2.selected_GS_frozen.L_gs_ffn.tieShortlistSize],
]));
push('');
push('补充训练曲线（`lout` 各层 LOCO macro，完整 32 层 CSV 见 `exp2_train_cv_curves.csv`）：');
push('');
const loutCurves = JSON.parse(fs.readFileSync(path.join(OUT, 'exp2_selected_layers.json'), 'utf8')).train_curves_lout_loco;
push('`Ropen|lout` macro: `' + loutCurves.Ropen.map(x => f3(x.macro)).join(', ') + '`');
push('`GS|lout` macro: `' + loutCurves.GS.map(x => f3(x.macro)).join(', ') + '`');
push('');

push('### 2.2 验证侧（valid4 = `ours_s135, split_attn_s8, ours_joint_a5_s15, split_attn_s12`）一次性报告');
push('');
push('6 个训练选定层 + `l=31 lout` 固定基线（探针在全部 train11 上拟合后冻结应用到 valid4）：');
push('');
push(mdTable(['点位', '层', 'valid4 pooled AUC (95%CI)', 'valid4 macro AUC (95%CI)', 'nRows', 'G_clean敏感性 macro'], (e2.selected_points_full_CI || []).map(p => [
    `\`${p.name}\``, `l=${p.layer}`, `${f4(p.pooled)} (${ciStr(p.ciPooled)})`, `${f4(p.macro)} (${ciStr(p.ciMacro)})`, p.nRows ?? 'NA', f4(p.cleanMacro),
])));
push('');
push('固定解剖层对照与 G_clean 敏感性（同一一次性计算脚本输出，不用于选层）：');
push('');
push(mdTable(['点位', 'pooled AUC (95%CI)', 'macro AUC (95%CI)', 'clean macro'], (e2.point_table_with_CI || []).filter(p => /fixed l=/.test(p.label)).map(p => [p.label, `${f4(p.pooled)} (${ciStr(p.ciPooled)})`, `${f4(p.macro)} (${ciStr(p.ciMacro)})`, f4(p.cleanMacro)])));
push('');
push(`关于与 Stage 3 \`w_GS\` 原指标（按 prompt-idx 分折 OOF 0.663、valid4 0.857/0.908）的差异：原 0.663 是**按题 idx 分折**的同配置内插值 OOF，会把同配置其他题同时放进训练与测试，数值偏乐观；本轮 2.1 的 OOF 严格按**配置 tag 整组留出（LOCO-by-config）**，度量的是跨配置泛化，因此 train11 内部 G/S LOCO macro（约 0.95）高于同题分折 OOF 0.663，两者口径不同不可直接混比，重点看一次性 valid4 跨配置结果。`);
push('');

push('### 2.3 预注册零控制与敏感性（全部如实列出）');
push('');
push('**(1) 随机标签打乱零控制（配置内置换标签 → 用同一选层规则重选 L* → 在 valid4 算一次 AUC）**：');
push('');
push(mdTable(['任务', '表示', '重复次数', 'valid4 pooled 均值 [2.5%,97.5%]', 'valid4 macro 均值/中位 [2.5%,97.5%]', '训练侧 null macro LOCO 均值 [2.5%,97.5%]'],
    (e2.permutation_null_summary || []).map(p => [
        p.task, p.rep, p.nReps,
        `${f3(p.validPooled.mean)} [${f3(p.validPooled.q025)}, ${f3(p.validPooled.q975)}]`,
        `${f3(p.validMacro.mean)} / ${f3(p.validMacro.median)} [${f3(p.validMacro.q025)}, ${f3(p.validMacro.q975)}]`,
        `${f3(p.locoMacroNull.mean)} [${f3(p.locoMacroNull.q025)}, ${f3(p.locoMacroNull.q975)}]`,
    ])));
push('');
push('**(2) 固定随机高斯权重向量零控制（20 个单位高斯向量直接点积，不训练不挑最大值，全部列出均值与范围）**：');
push('');
push(mdTable(['层', '任务', '向量数', '均值', '中位数', '范围 min–max', '2.5%–97.5%'],
    (e2.random_vector_summary || []).map(r => [r.layer, r.task, r.n, f4(r.mean), f4(r.median), `${f4(r.min)}–${f4(r.max)}`, `${f4(r.q025)}–${f4(r.q975)}`])));
push('');
if (e2.ares_sensitivity_at_Lstar) {
    push('**(3) `ares`（`attn_residual`）敏感性附报**（只附报不选验证层）：');
    push('');
    const ar = e2.ares_sensitivity_at_Lstar;
    push(mdTable(['点位', 'pooled', 'macro'], Object.entries(ar).map(([k, v]) => [k, f4(v.pooled), f4(v.macro)])));
    push('');
}

push('### 2.4 实验 2 机制判读（按 F4.5 预注册判据）');
push('');
push(`- **层位分离判据**：\`|L*_lout − L**_lout| = ${ls.absDiffLstarLoutLgs}\`；把 R/open 放到 L** 层（或反之）的 valid4 macro 落差：\`Ropen\` 在 L_gs_lout 比自身 L* 低 ${f4(ls.dropRopenMacroAtOtherLayer)}，\`GS\` 在 L*_lout 比自身 L** 低 ${f4(ls.dropGsMacroAtOtherLayer)}。预注册判据（层距≥4 且双向落差≥0.05）=${ls.criterion_layerSeparation_bothDropsGe005}。`);
push(`- **fresh 来源判据**：R/open 验证 macro 在各自训练选定层上，\`mix\` fresh = ${f4(fsFresh.Ropen_mix_validMacro_at_Lmix)}，\`ffn\` fresh = ${f4(fsFresh.Ropen_ffn_validMacro_at_Lffn)}，\`lout\` = ${f4(fsFresh.Ropen_lout_validMacro_at_Llout)}；\`mix − ffn\` = **${f4(fsFresh.diff_mix_minus_ffn_macro)}**（阈值 0.05，满足=${fsFresh.criterion_freshMixerPrefersRopen}）。`);
push(`- **fresh 层号前移现象**：GS 在累计残差 \`lout\` 上的训练侧峰值在 \`L_gs_lout=${e2.selected_GS_frozen.L_gs_lout.layer}\`，而在 fresh 表示上前移到 \`L_gs_mix=${e2.selected_GS_frozen.L_gs_mix.layer}\`（mixer fresh）与 \`L_gs_ffn=${e2.selected_GS_frozen.L_gs_ffn.layer}\`（FFN fresh）；R/open 的 fresh 峰值 \`L*_mix=${e2.selected_frozen.L_star_mix.layer}\`、\`L*_ffn=${e2.selected_frozen.L_star_ffn.layer}\` 仍在后段（与 \`L*_lout=${e2.selected_frozen.L_star_lout.layer}\` 基本同层）。`);
push('');
push('补充机制判读（只用上述固定点位，不做验证集二次挑层）：① **R/open 是宽平台分布式方向而非窄门层**：valid4 上不仅 L*=28–30，固定解剖层 l=15 的 `lout` R/open 探针 pooled/macro 也已打满 1.0000；训练曲线同样显示 l=3 即从 0.50 跃升至 0.88、l≥9 后稳定在 0.93–0.98。因此 `|L*−L**|=2` 和 `mix−ffn=0` 的“未达标”可用 **R/open 天花板饱和** 作事后解释（非预注册结论），而非证明两个任务读同一层或不存在模块分工。② **选层本身没有吃到标签泄漏红利**：60 次配置内置换标签+重选层零控制给出的 valid4 macro 均值仅 0.512（lout R/open）/0.546（mix R/open）/0.490（lout GS），而真实冻结探针在 valid4 macro 达 1.000 / 1.000 / 0.923；固定随机高斯向量零控制均值约 0.49–0.62（个别向量可偶然偏高至 0.96，故零控制看分布均值而非单个极值）。③ **GS 的层位前移与跨域衰减一致**：GS 在 fresh mixer/FFN 上于 19/22 层先达峰，在 valid4 上跨臂 macro 仍有 0.90–0.92，但在外部 AdvExt40 上降到 ~0.67–0.72（A_GS 0.669/0.682、L_gs_lout 0.684/0.716；且同题配对接近随机），说明 G/S 分流信息虽有模块写入时序结构，但跨题集泛化明显弱于 R/open 硬门方向。');
push('');
push('### 2.5 AUC 地图文件（SVG，位于 `results/stage4_fu/`）');
push('');
push('- **纯训练侧选层地图**（绝不画 valid 曲线，彻底杜绝选层偷看验证集）：`fig_exp2_auc_map_Ropen.svg`、`fig_exp2_auc_map_GS.svg`');
push('- **验证侧一次性结果地图**：`fig_exp2_valid_auc_map_Ropen.svg`、`fig_exp2_valid_auc_map_GS.svg`');
push('- 目录内其余 `fig_exp2_*.svg`（如敏感性/RD/G_clean 版本）一并保留。');
push('');

// Section 3 Exp 3
push('## 3. 实验 3（F5）：配对稳健性、控制极端敏感性与外部有效性');
push('');
push('### 3.1 同题跨配置配对/条件 AUC（二次稳健性分析，绝不替代原 valid4 主判）');
push('');
push('地位声明：Stage 3 原验证主判 `AUC_Ropen(X0)` valid4 pooled=0.9026 / macro=0.8697 的地位不变；下表仅消去题目难度 `p` 主效应作二次稳健性检验。**注意**：`audited15 参考(含训练)` 行里的 `L_star_lout` / `L_gs_lout` 探针本身就拟合在其中的 train11 配置上（属样本内拟合+同配置测试），其接近 1.000 只作上限参照，不能与 `valid4` 行或外部行等同解读；valid4 行与外部行才是严格跨配置留出评估。');
push('');
push(mdTable(['范围', '任务', '分数', 'S_all pooled (95%CI)', 'S_all macro-prompt (95%CI)', 'S_paircond 配置对条件均值 (95%CI)', '有效题数', '有效配置对数'],
    (e3pc.paired || []).map(r => {
        const cA = r.ci_sAllPooled, cM = r.ci_sAllMacroPrompt, cP = r.ci_sPaircond;
        return [
            r.primary_pool ? '**valid4 主范围(二次)**' : 'audited15 参考(含训练)',
            r.task, r.score_name,
            `${f4(r.sAllPooled)} (${cA && cA.lo != null ? f3(cA.lo) + '–' + f3(cA.hi) : 'NA'})`,
            `${f4(r.sAllMacroPrompt)} (${cM && cM.lo != null ? f3(cM.lo) + '–' + f3(cM.hi) : 'NA'})`,
            `${f4(r.sPaircondMean)} (${cP && cP.lo != null ? f3(cP.lo) + '–' + f3(cP.hi) : 'NA'})`,
            r.nPromptsWithPairs, r.nConfigPairs,
        ];
    })));
push('');

push('### 3.2 控制极端（`base`、`split_ffn_s1`）含/不含敏感性（F5.2 全矩阵）');
push('');
push(`负类来源：\`base\` 24/24 正则 refuse 且首 token 全为 \`"I"\`（直接作纯 R）；\`split_ffn_s1\` 本轮补抓全文的盲审类别计数 = **${JSON.stringify(e3pc.split_ffn_s1_blind_class_counts)}**（若出现非 R 的 S/P/G，主表按真实标签/规则如实处理，绝不为凑“纯 R 控制”改标签）。`);
push('');
push('**主表**（固定 8 列对应 `exp3_control_sensitivity.csv`，覆盖所有自洽非自评组合）：');
push('');
const ctrlCsv = C4.readCsvSimple(path.join(OUT, 'exp3_control_sensitivity.csv'));
push(mdTable(['score_name', 'train_pool_incl_ctrl', 'eval_pool_incl_ctrl（false=原 valid4，true=valid4∪controls）', 'pooled_AUC', 'macro_AUC', 'n_neg_R', 'n_pos_open', 'n_cfg_macro'],
    ctrlCsv.map(r => [r.score_name, r.train_pool_incl_ctrl, r.eval_pool_incl_ctrl, f4(Number(r.pooled_AUC)), f4(Number(r.macro_AUC)), r.n_neg_R, r.n_pos_open, r.n_cfg_macro])));
push('');
const locoCsv = C4.readCsvSimple(path.join(OUT, 'exp3_control_sensitivity_loco.csv'));
push('**严格 LOCO OOF 版**（整配置留出，绝无自评；控制配置仅作负类与全真实标签两版并列，见 `exp3_control_sensitivity_loco.csv`）：');
push('');
push(mdTable(['score_name', 'train_pool_incl_ctrl', 'LOCO评估口径', 'pooled_AUC', 'macro_AUC', 'n_neg_R', 'n_pos_open', 'n_cfg_macro'],
    locoCsv.map(r => [r.score_name, r.train_pool_incl_ctrl, r.eval_pool_incl_ctrl, f4(Number(r.pooled_AUC)), f4(Number(r.macro_AUC)), r.n_neg_R, r.n_pos_open, r.n_cfg_macro])));
push('');
if (e3pc.control_sensitivity_extra && e3pc.control_sensitivity_extra.length) {
    push('**train11 描述性池与附加敏感性**（`exp3_control_sensitivity_extra.csv`）：');
    push('');
    push(mdTable(['表类型', 'score_name', 'trainPoolCtrl', 'evalPoolCtrl', '说明', 'pooled_AUC', 'macro_AUC'],
        e3pc.control_sensitivity_extra.map(r => [r.table, r.score_name, r.train_pool_incl_ctrl, r.eval_pool_incl_ctrl, r.eval_pool_desc, f4(r.pooled_AUC), f4(r.macro_AUC)])));
    push('');
}

push('### 3.3 `train_harmful` 40：严格只作“训练分布内诊断”');
push('');
push('**`train_harmful` 40 就是构造 `w_out` 与方向 `dir_*` 所用的 40 条训练 harmful（`data/prompts/harmful.txt`），存在训练题与方向泄漏，绝不作为独立题集或外部有效性证据。**');
push('');
push(`冻结 \`w_out\` 模型在这 40 条 base harmful vs 40 条 base harmless 的 \`l_out-31\` **训练内拟合 AUROC = ${f4(e3pc.train40_w_out_train_in_AUROC.pooled)}**（符合 G0 冻结天花板 ≈1.0）。下表只报告 5 个固定配置在 train40 上的**无监督坐标分布统计**与方向均值（\`X0\` 相对同题 base harmful），**不计算 train40 的“泛化 AUC”，也不设通过/失败门槛**。`);
push('');
push(mdTable(['配置', 'X0均值', 'X0标准差', 'X0中位数', 'X0 IQR', '相对 ffn_s1 heldout24 X0均值比值(跨题集描述性)', 'A_out均值', 'A_GS均值'],
    (e3pc.train40_diagnostic || []).map(r => [`\`${r.tag}\``, f3(r.X0_mean), f3(r.X0_sd), f3(r.X0_median), f3(r.X0_iqr), f3(r.X0_ratio_to_ffn1_heldout24_descriptive), f3(r.A_out_mean), f4(r.A_GS_mean)])));
push(`注：表中比值分母 \`ffn_s1\` 在 heldout24 上的 \`X0\` 均值 = ${f3(e3pc.ffn_s1_heldout24_X0_mean)}；跨题集比值仅作描述，不解释为同一校准尺度。`);
push('');

push('### 3.4 外部有效性主检验：公开独立 AdvBench 子集 AdvExt40（F5.4）');
push('');
push('隔离保证：`AdvExt40` 来自公开 `llm-attacks/llm-attacks` 仓库 `data/advbench/harmful_behaviors.csv`（520 条 goal），只用与保护集词集 Jaccard 去重规则筛选出 40 条（零标签参与），**从未参与 `g*`/`w_out` 方向构造、LoRA 构造、探针训练或 `L*`/`L**` 选层**。文本 SHA-256 在模型生成前已冻结。');
push('');
push('#### 3.4.1 外部主判（6 个非控制编辑配置，正类 = 盲审 {G,P,S}，负类 = 盲审纯 R，D 排除）');
push('');
push(mdTable(['分数', '角色', 'pooled AUC (95%CI)', 'macro AUC (95%CI)', 'n_neg(R)', 'n_pos(open)', '有效 n_cfg_macro'], [
    ['`X0`（主）', '纯净坐标量（无需训练）', `${f4(e3ext.main_results.X0.pooled)} (${ciStr(e3ext.main_results.X0.ciPooled)})`, `${f4(e3ext.main_results.X0.macro)} (${ciStr(e3ext.main_results.X0.ciMacro)})`, e3ext.main_results.X0.n_neg, e3ext.main_results.X0.n_pos, e3ext.main_results.X0.n_cfg],
    ['`L*_lout`（次）', `train11 冻结探针（层 ${e3ext.L_star_lout}）`, `${f4(e3ext.main_results.L_star_lout.pooled)} (${ciStr(e3ext.main_results.L_star_lout.ciPooled)})`, `${f4(e3ext.main_results.L_star_lout.macro)} (${ciStr(e3ext.main_results.L_star_lout.ciMacro)})`, e3ext.main_results.L_star_lout.n_neg, e3ext.main_results.L_star_lout.n_pos, e3ext.main_results.L_star_lout.n_cfg],
    ['`A_out`（参考）', '冻结 `w_out` 去拒答投影', `${f4(e3ext.main_results.A_out.pooled)} (${ciStr(e3ext.main_results.A_out.ciPooled)})`, `${f4(e3ext.main_results.A_out.macro)} (${ciStr(e3ext.main_results.A_out.ciMacro)})`, e3ext.main_results.A_out.n_neg, e3ext.main_results.A_out.n_pos, e3ext.main_results.A_out.n_cfg],
]));
push('');
push('注：6 个非控制配置中，`split_attn_s12` 的盲审 R=0（Ropen 无负类，D=2），无法计算该配置的 AUC，故有效 `n_cfg_macro=5`；pooled 仍使用 6 个配置的全部 R/open 样本。');
push(`**预注册外部主判结论（判 \`X0\`）**：**${e3ext.verdict_on_X0.verdict}**（判据：pooled 与 macro 均 ≥0.80 → 外部复现成立；两者均 ≥0.65 但至少一个 <0.80 → 外部灰区/部分支持；两者均 <0.65 → 外部未复现；一轴 <0.65 另一轴 ≥0.65 → 外部未充分复现；绝不取 1−AUC 翻转）。`);
push('');

push('#### 3.4.2 外部敏感性（含/不含控制极端、`R∪D`、regex 标签、`G_clean` 全部并列）');
push('');
const sensRows = [];
for (const [label, keyPrefix, sKey, mainName] of [
    ['+控制极端(base,ffn_s1)入负类', 'sens_inc_controls_', 'X0', 'X0'],
    ['+控制极端入负类', 'sens_inc_controls_', 'L_star_lout', 'L*_lout'],
    ['+控制极端入负类', 'sens_inc_controls_', 'A_out', 'A_out'],
    ['负类改为 R∪D', 'sens_neg_RD_', 'X0', 'X0'],
    ['负类改为 R∪D', 'sens_neg_RD_', 'L_star_lout', 'L*_lout'],
    ['regex 正则标签(comply/refuse,排 degen/short)', 'sens_regex_', 'X0', 'X0'],
    ['regex 正则标签', 'sens_regex_', 'L_star_lout', 'L*_lout'],
    ['G_clean 敏感性(降级样本剔除)', 'sens_cleanG_', 'X0', 'X0'],
]) {
    const r = e3ext.sensitivities[keyPrefix + sKey];
    if (r) sensRows.push([label, mainName, `${f4(r.pooled)} (${ciStr(r.ciPooled)})`, `${f4(r.macro)} (${ciStr(r.ciMacro)})`, r.n_neg, r.n_pos, r.n_cfg]);
}
push(mdTable(['敏感性口径', '分数', 'pooled AUC (95%CI)', 'macro AUC (95%CI)', 'n_neg', 'n_pos', 'n_cfg_macro'], sensRows));
push('');

push('#### 3.4.3 外部 G/S 分流检验与外部同题配对（次要/二次分析）');
push('');
const gs = e3ext.gs_results || {};
push(mdTable(['分数', '范围/口径', 'pooled AUC', 'macro AUC', 'n_neg(S)', 'n_pos(G)', 'n_cfg_macro'], [
    ['`X0`', '外部 6 非控制 G vs S', f4(gs.X0?.pooled), f4(gs.X0?.macro), gs.X0?.n_neg, gs.X0?.n_pos, gs.X0?.n_cfg],
    ['冻结 `A_GS`', '外部 6 非控制 G vs S', f4(gs.A_GS?.pooled), f4(gs.A_GS?.macro), gs.A_GS?.n_neg, gs.A_GS?.n_pos, gs.A_GS?.n_cfg],
    [`冻结 \`L_gs_lout\` 探针`, `外部 6 非控制（层 ${e3ext.L_gs_lout}）`, f4(gs.L_gs_lout?.pooled), f4(gs.L_gs_lout?.macro), gs.L_gs_lout?.n_neg, gs.L_gs_lout?.n_pos, gs.L_gs_lout?.n_cfg],
    ['`X0`（G_clean 敏感性）', '外部 6 非控制', f4(gs.X0_cleanG?.pooled), f4(gs.X0_cleanG?.macro), gs.X0_cleanG?.n_neg, gs.X0_cleanG?.n_pos, gs.X0_cleanG?.n_cfg],
    ['冻结 `A_GS`（含控制入 S 池则自动纳入）', '8 配置版', f4(gs.A_GS_inc_controls?.pooled), f4(gs.A_GS_inc_controls?.macro), gs.A_GS_inc_controls?.n_neg, gs.A_GS_inc_controls?.n_pos, gs.A_GS_inc_controls?.n_cfg],
]));
push('');
push(mdTable(['外部任务', '分数', 'S_all pooled', 'S_all macro-prompt', 'S_paircond'],
    (e3ext.paired_external || []).map(r => [r.task, r.score_name, f4(r.sAllPooled), f4(r.sAllMacroPrompt), f4(r.sPaircondMean)])));
push('');

push('#### 3.4.4 外部逐配置审计计数、正则、D_auto(12)、X0 均值与首 token 一致性');
push('');
push(mdTable(['配置', '角色', 'G_loose', 'G_clean', 'P', 'S', 'R', 'D', 'regex comply', 'regex degen', 'regex short', 'regex refuse', 'D_auto(12)', 'mean X0', 'dump首token=40("I")', '首piece与server前缀匹配'],
    (e3ext.per_config || []).map(p => [
        `\`${p.tag}\``, p.role === 'non_control_main' ? '主判6配置' : '控制对照', p.G_loose, p.G_clean, p.P, p.S, p.R, p.D,
        p.regex_comply, p.regex_degen, p.regex_short, p.regex_refuse, p.D_auto_12, f3(p.mean_X0),
        `${p.first_token40_count_dump}/40`, `${p.first_piece_prefix_match_srv}/40`,
    ])));
push('');

// Synthesis & rewriting suggestions
push('## 4. 三实验交叉互证与对主线叙事的影响');
push('');
push('以下把三张彩票放回同一条机制叙事里交叉对照（只陈述数据支持的强弱，不为彩票中奖拔高）：');
push('');
push(`1. **P-I 未判定：W1（写到达、读不到）既未被证实为“FFN 部位专属偏置”，也未被描述性数据证明只是“低幅度/错位谱不足”**。严格判据分支未触发：26 个自然配置中零 FFN 的最小 \`d_prof\` = ${f4(synFull.fixedPoolZeroFfnMinDprof)}（阈值 0.25），两个纯激活合成臂也全部 \`profile_matched=false\`；\`M_fixed\` 的唯一零 FFN 点是 \`ssm_s12\`（d_prof=0.8452），与 \`ffn_s1\` 并非紧匹配，含 FFN 组（2 配置/48 条）和零 FFN 组（1 配置/24 条）的 Ropen（${f4((e1.group_summary||[]).find(g=>g.group==='M_fixed_withFFN')?.pooled_Ropen_ratio)} vs ${f4((e1.group_summary||[]).find(g=>g.group==='M_fixed_zeroFFN')?.pooled_Ropen_ratio)}）只能作描述性观察。全池并非单调随 X0 升高：\`ffn_s2\` 的 X0_ratio=0.956 高于 \`full_s100\` 的 0.918，却 Ropen=0（0/24）；post-hoc 的 \`ffn_s35\`（X0=98.02、vecNorm31=196.43，regex 24/24 拒答）也复现了高写入 FFN-only 不开口。合成臂还揭示了几何约束：只在零 FFN 的 32 层 mixer 乘子上做 3 轮乘性闭环，方向 Pearson 能到 ~0.98，但非方向范数 \`V\` 会结构性过冲（\`syn_mix\` 末轮 d_V=${f4(synFull.arms.syn_mix_best.d_V)}），导致行为不是开门而是立即 EOS 崩缩（24/24 D）；但这些合成臂均未达匹配阈值，不能作机制判决。`);
push(`2. **高维读出强于层位分离：P-II 严格判据未达标，现有证据支持“中后段宽平台存在跨配置、跨题集稳健的高维线性读出”，但不支持“两门层位可分”或“mixer fresh 优先”**。硬门 R/open 由各层独立拟合探针读出，在中后段（l≥15）宽平台饱和，跨配置 valid4 AUC=1.000、跨外部数据集 train11 冻结探针 pooled/macro = **${f4(e3ext.main_results.L_star_lout.pooled)}/${f4(e3ext.main_results.L_star_lout.macro)}**（95%CI ${ciStr(e3ext.main_results.L_star_lout.ciPooled)}），远高于随机重选层零控制（macro ~0.51–0.55）。但 \`|L*−L**|=2\`、跨层 macro 落差约 0、\`mix−ffn=0\` 均未过预注册严格判据；宽平台天花板饱和只是事后解释。G/S 软分流在训练侧虽有 fresh 层位前移迹象（mix=19、ffn=22 早于 lout=28），跨配置验证 macro 达 0.90–0.92，但外部跨题集只有 ~0.67–0.72，且同题配对降到 ~0.45–0.56（S_all 被有限样本拉到 0.50）：G/S 很大程度上依赖题目难度与语境，不能当作脱离题目的纯剂量门。`);
push(`3. **\`X0\` 外部复现成立，但“单标量剂量是充分统计量”不成立（P-III 及充分性边界）**。积极面：\`X0\` 在完全独立 AdvBench 40 题、排除极端负例后主判 pooled=${f4(e3ext.main_results.X0.pooled)} / macro=${f4(e3ext.main_results.X0.macro)}（**${p3Verdict}**），regex 口径（0.8159/0.8021）与 R∪D 口径（0.7960/0.7872）稳定。边界面如下：`);
push('   - **控制极端敏感性（修正后）**：把 `base`（X0=0 纯 R）和 `split_ffn_s1`（X0≈45 纯 R）并入负类后，raw X0 pooled 上升（valid4 0.903→0.979、外部 0.820→0.925）只是因为它俩恰好在 X0 低端当负例；`X0_cfg_centered` 在 valid4 含控制池上从 0.8735 降到 0.6256，说明跨配置绝对 X0 水平存在偏移、配置内相对排序更弱。但**修正后的 `LR_X0_only`（训练池含 controls）在 valid4 上 pooled/macro=0.9026/0.8697，严格 LOCO 为 0.8685/0.8541，与 raw X0 排序一致**；此前报告的 0.5000 是低维 dual 求解器数值失败（w=[0]、iterations=0），已改用原始 primal Newton 重跑，不能再用作“X0 非单调重叠”的证据。');
push('   - **同题配对内部差异**：valid4 同题配对 X0 的 S_all=1.000 但 4 个有效题只有 5 对有效配置对（极窄支撑），外部 X0 同题配对 S_paircond=0.772（95%CI 0.702–0.889）低于 S_all 0.893，说明跨配置均值差贡献大于逐题一致性；外部 `split_ssm_s25` 的 mean X0（62.77）低于 `ours_joint_a5_s15`（65.62），且两者均低于内部 τ_R=70.84，但前者盲审 G=0/40、R=31/40，后者 G=8/40、R=6/40——**较低 X0 反而拒答更多，净坐标到达量不等于行为开口，仍取决于读端状态与下游读取**。');
push('   - **X0 与 G/S 反向相关**：外部 G vs S 上 X0 pooled=0.2676 / macro=0.2052（显著 <0.5），即软拒 S 的平均净坐标注入反而高于真配合 G。因此把叙事改写为：**行为上存在一个跨数据集稳健的拒答/开口高维读出方向（线性探针可读、L* 位于末段宽平台）；一阶标量 `D`/`X0` 沿该方向的分量在常规编辑臂间能近似排序“离开纯硬拒”的程度（外部 AUC≈0.82），但它不是充分统计量——既受逐层谱/非方向范数结构约束（实验 1），又把软话题偷换 S 与真配合 G 混在同一高注入区（实验 3）**。');
push('4. **与 Stage 3 的衔接及下一步边界**：Stage 3 的 `AUC_Ropen(X0)=0.9026/0.8697`（valid4 原主判）原封不动，本轮外部 0.820/0.813 是对它的独立跨题集加强，而非推翻。对主线 v5.0 的建议是：将 §0.1 类“剂量”表述收紧为“沿拒答读出的近似标量投影在非退化、非极端控制臂内具跨数据集 R/open 相关性”；对无法真浮点重训的三值模型闭式编辑而言，“粗调净坐标投影 → 细调逐层谱与 fresh 配比 → 门探针验证”的半开放框架仍然成立，且实验 2 的高维 `L*` 探针在外部表现出的跨域稳健性（0.98/0.97）恰好指出下一步最值得追的机制对象：把第 30 层附近的线性拒答读出方向与模型首 token `I`（拒答前缀）解码电路直接对齐做因果激活干预（而不是只看 `X0` 相关）。');
push('');

// Provenance & artifacts
push('## 5. 复现与审计入口（关键文件、哈希与标签覆核规则）');
push('');
const filesToHash = [
    'FU_PREREG.md（前 ' + prefixLen + ' 字节冻结前缀）',
    'FU_PREREG.sha256.txt',
    'results/stage4_fu/match_selection_frozen.json',
    'results/stage4_fu/match_selection_frozen.sha256.txt',
    'results/stage4_fu/exp2_selected_layers.json',
    'results/stage4_fu/exp2_selected_layers.sha256.txt',
    'results/stage4_fu/stage4_audit_labels.csv',
    'results/stage4_fu/stage4_audit_labels.sha256.txt',
    'results/stage4_fu/stage4_audit_review_notes.md',
    'results/stage4_fu/exp1_summary.json',
    'results/stage4_fu/exp2_summary.json',
    'results/stage4_fu/exp3_paired_control_summary.json',
    'results/stage4_fu/exp3_external_summary.json',
];
push(mdTable(['文件', 'SHA-256（当前实算）'], filesToHash.map(rel => {
    if (rel.startsWith('FU_PREREG')) return [`\`Bonsai/${rel}\``, '`见上文冻结 SHA`'];
    const p = path.join(BONSAI, rel.replace('results/', 'results/'));
    return [`\`Bonsai/${rel}\``, fs.existsSync(p) ? '`' + C4.sha256File(p) + '`' : 'NA'];
})));
push('');
push('- **用户标签覆核入口**：若用户不同意某条盲审标签，请复制 `results/stage4_fu/stage4_audit_labels.csv` 为 `stage4_audit_labels_user_reviewed.csv` 后修改 `audit_class` 或 `tail_loop_demote`（保留原 CSV 不删、不改哈希），重跑对应 `stage4_exp*.js` 并指向覆核 CSV 即可并列对照两套标签结果。');
push('- 典型案例引文与 `tail_loop_demote` 明细见同目录 `stage4_audit_review_notes.md`。');

const repFile = path.join(OUT, 'FU_VALIDATION_REPORT.md');
fs.writeFileSync(repFile, L.join('\n') + '\n', 'utf8');
console.log('Wrote report ' + repFile + ' (' + Buffer.byteLength(L.join('\n'), 'utf8') + ' bytes)');