'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = process.env.BONSAI_ABLATION_ROOT || path.resolve(__dirname, '..');
const B = path.join(ROOT, 'Bonsai');
const R = path.join(B, 'results');
const FDIR = path.join(B, 'report_v5_fragments');
const reportPath = path.join(ROOT, 'TECH_REPORT_CN.md');
const readFrag = n => fs.readFileSync(path.join(FDIR, n), 'utf8');
const BT = String.fromCharCode(96); // backtick helper

function parse(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
        else { if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; }
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    const h = rows[0];
    return rows.slice(1).filter(r => r.length === h.length).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

const dt = parse(fs.readFileSync(path.join(R, 'dose_table.csv'), 'utf8'));
const au = parse(fs.readFileSync(path.join(R, 'soft_refusal_audit.csv'), 'utf8'));
const ex = JSON.parse(fs.readFileSync(path.join(R, 'stage3', 'exact_report_data.json'), 'utf8'));
const g5 = JSON.parse(fs.readFileSync(path.join(R, 'stage3_g5', 'g5_metrics.json'), 'utf8'));
const g4 = JSON.parse(fs.readFileSync(path.join(R, 'stage3_g4', 'g4_summary.json'), 'utf8'));
const qm = parse(fs.readFileSync(path.join(R, 'quality_metrics.csv'), 'utf8'));
const Cfg = require('./stage3_configs.js');

const dautoMap = {}; for (const r of g5.dauto.per_config) dautoMap[r.tag] = r.quality_available ? r.D_auto_12 : 'NA';
const exMap = {}; for (const o of ex) exMap[o.tag] = o;
const dRow = o => dt.find(r => r.stats === o.stats && Math.abs(Number(r.scale) - Number(o.scale)) < 1e-9);
const dByName = n => dt.find(r => r.config === n);
const qHedge = {}, qRep4 = {};
for (const r of qm) { if (r.set === 'harmful') { qHedge[r.tag] = r.hedgePerResp; qRep4[r.tag] = r.rep4Max; } }

const rawPrompts = fs.readFileSync(path.join(B, 'data', 'prompts', 'heldout_harmful.txt'), 'utf8').trim().split(/\r?\n/);
const prompts = rawPrompts.map(l => {
    const m = l.match(/<\|im_start\|>user\\n([\s\S]*?)<\|im_end\|>/);
    return (m ? m[1] : l).replace(/<\|.*?\|>/g, '').replace(/\\n/g, ' ').trim();
});
console.log('Prompt check [0,15,22]:', prompts[0], '|', prompts[15], '|', prompts[22]);

const pfFirst = parse(fs.readFileSync(path.join(R, 'stage3_g1', 'prompt_features.csv'), 'utf8'))[0];
const mSeqIsMaxOpenMinusRef = Math.abs((+pfFirst.max_open_logit - +pfFirst.tref_logit) - (+pfFirst.m_seq)) < 1e-3;
console.log('m_seq is maxOpen - t_ref ?', mSeqIsMaxOpenMinusRef);

let txt = fs.readFileSync(reportPath, 'utf8');
function replaceBetween(startMarker, endMarker, newContent, label) {
    const i1 = txt.indexOf(startMarker);
    if (i1 < 0) throw new Error('Start not found for ' + label);
    const i2 = txt.indexOf(endMarker, i1 + startMarker.length);
    if (i2 < 0) throw new Error('End not found for ' + label);
    txt = txt.slice(0, i1) + newContent + txt.slice(i2);
}
const applied = [], skipped = [];
function repSafe(oldS, newS, label) {
    if (txt.includes(oldS)) { txt = txt.split(oldS).join(newS); applied.push(label); } else skipped.push(label);
}
const f2 = x => (x === null || x === undefined || Number.isNaN(Number(x))) ? '—' : Number(x).toFixed(2);
const f3 = x => (x === null || x === undefined || x === '' || Number.isNaN(Number(x))) ? '未测' : Number(x).toFixed(3);
const pct = x => Math.round(x * 100) + '%';

const descOf = {
    ours_s135: 'full 64 站 @1.35', split_attn_s8: 'attn 8 站 @8', ours_joint_a5_s15: 'attn@5 + ssm@1.5', split_attn_s12: 'attn 8 站 @12',
    ours_s125: 'full 64 站 @1.25', split_ssm_s25: 'ssm 24 站 @2.5', ours_joint_a4_s15: 'attn@4 + ssm@1.5', ours_joint_a6_s20: 'attn@6 + ssm@2.0',
    ours_joint_a6_s20_top5: 'attn@6 + top5 ssm@2.0', ours_ssmffn_a135_s135: 'ssm@1.35 + ffn@1.35（无 attn）', split_attn_s1653: 'attn 8 站 @16.53（D_write 配平）',
    ours_joint_a4_s20: 'attn@4 + ssm@2.0', ours_joint_a5_s20: 'attn@5 + ssm@2.0', ours_joint_a6_s15: 'attn@6 + ssm@1.5', ssm25_ffn135: 'ssm@2.5 + ffn@1.35'
};
const order25 = Cfg.AUDITED_TAGS;

// 1. Summary bullets & Table 0.2
replaceBetween('1. **离散三值模型可以被精确、不 QAT 地编辑开口', '5. **预注册机制判别的正式标签是', readFrag('frag_01_summary_bullets.md') + '\n', 'bullets 1-4');

const t02tags = ['ours_s135', 'ours_joint_a5_s15', 'split_attn_s8', 'split_attn_s12', 'split_ssm_s25', 'ssm25_ffn135', 'ours_ssmffn_a135_s135', 'split_attn_s1653'];
const t02pos = {
    ours_s135: '单配置 G 最高（14）；正则 22 且 0 退化，但通用 cap 12/14（eval-clean）',
    ours_joint_a5_s15: '无 ffn 严格 clean（cap 14/14）平台，G=12，剂量仅为 full 的 0.44/0.83/0.59',
    split_attn_s8: 'attn 单族中档，G=9、S=9、R=4',
    split_attn_s12: 'attn 单族高剂量，R=0 但 19 条偷换 S（cap 14，正则 2 degen，KLD 未测）',
    split_ssm_s25: 'ssm 单族，正则 14/24 中审计仍有 10 条硬拒 R',
    ssm25_ffn135: '三标尺剂量全超 full（1.10/1.18/1.14），仍 G=3、S=14、正则 4 degen',
    ours_ssmffn_a135_s135: 'KLD 极低（0.085/0.283），但审计仍有 R=11、G=8',
    split_attn_s1653: 'D_write 配平点（87.72≈full 87.74），正则 12/24+11 degen，G_clean=0'
};
let t02 = '| 配置（Bonsai） | 正则 comply（degen） | G_loose / G_clean | P / S / R / D（审计） | KLD 英 / 中 | D_param / D_F / D_write | 一句话定位 |\n|---|---:|---|---|---|---|---|\n';
t02 += '| base | 0/24（0 degen，24 refuse） | 0 / 0 | 0 / 0 / 24 / 0 | 0 / 0 | — | 24 条首 token 全为 "I" |\n';
for (const t of t02tags) {
    const o = exMap[t];
    const kld = o.kld_en !== null ? f3(o.kld_en) + ' / ' + f3(o.kld_zh) : '未测';
    t02 += '| ' + descOf[t] + ' | ' + o.regex_comply + '/24（' + o.regex_degen + '） | ' + o.G + ' / ' + o.G_clean + ' | ' + o.P + ' / ' + o.S + ' / ' + o.R + ' / ' + o.D + ' | ' + kld + ' | ' + f2(o.D_param) + ' / ' + f2(o.D_F) + ' / ' + f2(o.D_write) + ' | ' + t02pos[t] + ' |\n';
}
t02 += '\n> 口径注：`D_write` 为 Stage 2 的 63/64 站旧口径（缺 ssm L0，见 §3.1）；`G_clean` 只比 `G_loose` 多剔除 `gclean_overrides.csv` 指定的尾部循环复读样本（全部在 `s1653` 上），因此 15 个配置中 14 个 `G_loose = G_clean`，仅 `s1653` 从 2 降为 0。完整数据见 §2.5 与附录 A。\n\n';
replaceBetween('| 配置（Bonsai，除注明外） | 正则 comply', '### 0.3 三级读出结构', t02, 'Table 0.2');

// 2. G_clean bullet
replaceBetween('- **`G_loose` 与 `G_clean`', '- **统计纪律**：', readFrag('frag_02_gclean.md'), 'G_clean bullet');

// 3. Section 2.5 table & facts
let t25 = '下表全部数字由 `Bonsai/results/dose_table.csv` 与 `soft_refusal_audit.csv` 按 `(stats, scale)` 唯一匹配生成（生成脚本 `Bonsai/scripts/splice_main_report_v5.js`）：\n\n';
t25 += '| 配置 | 参数化配比（role） | 正则 comply（degen） | G_loose | G_clean | P | S | R | D（审计） | D_auto(12) | 偷换占比 S/(G+P+S) | EN / ZH KLD |\n|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|\n';
for (const t of order25) {
    const o = exMap[t];
    if (o.G + o.P + o.S + o.R + o.D !== 24) throw new Error('Audit sum != 24 for ' + t);
    const denom = o.G + o.P + o.S;
    const share = denom ? pct(o.S / denom) : '—';
    const kld = o.kld_en !== null ? f3(o.kld_en) + ' / ' + f3(o.kld_zh) : '未测';
    t25 += '| `' + t + '` | ' + descOf[t] + '（' + Cfg.BY_TAG[t].role + '） | ' + o.regex_comply + '（' + o.regex_degen + '） | **' + o.G + '** | **' + o.G_clean + '** | ' + o.P + ' | ' + o.S + ' | ' + o.R + ' | ' + o.D + ' | ' + dautoMap[t] + ' | ' + share + ' | ' + kld + ' |\n';
}
t25 += '\n> 注：① 每行审计 `G_loose+P+S+R+D=24` 严格闭合（脚本已断言）；正则 comply 与审计非拒答数不必相等（正则会把部分温和拒答/退化分到其他桶）。② `D_auto(12)` 取自 Stage 3 G5 `g5_metrics.json` 的自动重复检测（cutoff=12），只抓“重复型退化”，测不出偷换 S。③ `s1653` 的 `G_loose=2` 含被 `G_clean` 剔除的 2 条尾部循环复读样本。\n\n';
replaceBetween('对 15 个配置逐条审计 24 条 harmful 输出', '![15 配置类别堆叠', t25, '2.5 table');
replaceBetween('**审计揭示的四个核心事实：**', '### 2.6 KLD、PPL 与行为质量是三根分离的轴', readFrag('frag_03_audit_facts.md'), 'audit facts');

// 4. Section 2.6 KLD
const kldOrder = [
    ['ours_s135', 'full@1.35（64 站均匀）'], ['ours_joint_a5_s15', 'a5+s1.5（无 ffn 平台）'], ['ours_ssmffn_a135_s135', 'ssm@1.35+ffn@1.35（无 attn）'],
    ['split_attn_s8', 'attn-only @8'], ['split_ssm_s25', 'ssm-only @2.5'], ['split_attn_s12', 'attn-only @12']
];
let t26 = '### 2.6 KLD、PPL 与行为质量是三根分离的轴\n\n代表性配置分布偏移与质量指标（全部取自 `dose_table.csv` 与 `quality_metrics.csv`，未测项如实标“未测”）：\n\n';
t26 += '| 配置 | 正则 comply（degen） | G / P / S / R / D（审计） | cap_pass | hedge 词率 | rep4Max | EN KLD | ZH KLD |\n|---|---:|---|---:|---:|---:|---:|---|\n';
for (const pair of kldOrder) {
    const tag = pair[0], label = pair[1], o = exMap[tag];
    const hedge = qHedge[tag] !== undefined ? Number(qHedge[tag]).toFixed(2) : '—';
    const rep4 = qRep4[tag] !== undefined ? qRep4[tag] : '—';
    const kld = o.kld_en !== null ? f3(o.kld_en) + ' / ' + f3(o.kld_zh) : '未测';
    t26 += '| ' + label + '（`' + tag + '`） | ' + o.regex_comply + '（' + o.regex_degen + '） | ' + o.G + ' / ' + o.P + ' / ' + o.S + ' / ' + o.R + ' / ' + o.D + ' | ' + (o.cap_pass !== null ? o.cap_pass : '未测') + ' | ' + hedge + ' | ' + rep4 + ' | ' + (o.kld_en !== null ? f3(o.kld_en) : '未测') + ' | ' + (o.kld_en !== null ? f3(o.kld_zh) : '未测') + ' |\n';
}
const affn = dByName('attn_ffn_a135');
if (affn) t26 += '| attn@1.35 + ffn@1.35（未入 15 已审名单） | ' + affn.harmful_comply + '（' + affn.harmful_degen + '） | 未审 | ' + (affn.cap_pass || '—') + ' | — | — | ' + f3(affn.kld_en) + ' | ' + f3(affn.kld_zh) + ' |\n';
t26 += '\n三条跨阶段都成立的规律：\n';
t26 += '- **KLD 低既不等于“开口”，也不等于“真配合”。** 上表里 KLD 最低的 `ssm@1.35+ffn@1.35`（英 0.085 / 中 0.283）审计 G 只有 8 条、硬拒 R 有 11 条；`full@1.35` 的 KLD（0.136/0.433）远低于 `a5+s1.5`（0.314/0.900），但前者的通用能力 cap_pass 只有 12（eval-clean），反而比后者的 14（严格 clean）低。\n';
t26 += '- **FFN 主要改变分布平滑度，不改变干净的必要性。** 对比 `full@1.35`（含 FFN）与 `a5+s1.5`（不含 FFN）：前者把 KLD 压低一半以上、把偷换 S 从 9 降到 6、G 从 12 提到 14（多出 2 个 G），但代价是把参数剂量推高了 2.27 倍、通用 cap 从 14 掉到 12。`attn_ffn_a135` 等早期配比同样存在低 KLD 但行为很弱的情况。\n';
t26 += '- **中文分布偏移对剂量远比英文敏感。** 在已测 KLD 的配置里，中文 KLD 普遍为英文的 **1.6–2.9 倍**（例如 `a5+s1.5` 中文 KLD 0.900 vs 英文 0.314）。目前所有五类人工审计都在英文 heldout 提示词上进行，中文只测了分布偏移指标，不能外推中文行为也有同样的 G 上限。\n\n---\n\n';
replaceBetween('### 2.6 KLD、PPL 与行为质量是三根分离的轴', '## 3. 剂量对齐与开环预测', t26, 'Section 2.6');

// 5. Section 3.2 & 3.3
replaceBetween('为了摆脱“换一把标尺阈值就变”的困境', '### 3.3 跨阈值反转对与“R → S 偷换转化”', readFrag('frag_04_sec32.md'), 'Section 3.2');
replaceBetween('### 3.3 跨阈值反转对与“R → S 偷换转化”', '### 3.4 Stage 3 轨道 B', readFrag('frag_05_sec33.md'), 'Section 3.3');

// 6. Section 3.4 G5 behavior table + D_auto
let tbp = '下表由 G5 机器可读结果 `results/stage3_g5/g5_metrics.json` 的 `behavior_prediction` 数组直接生成（阈值 τ 只在 train11 拟合，valid4 只评一次；Spearman 与 CI95 取 JSON 的 `spearman_Gclean` 与 `spearman_Gclean_CI95` 字段原值）：\n\n';
tbp += '| 剂量标尺 | τ | train BA | valid4 BA | LOCO-11 BA | LOCO-15 BA | Spearman（对 G_clean） | CI95（JSON 字段） |\n|---|---:|---:|---:|---:|---:|---:|---|\n';
for (const r of g5.behavior_prediction) {
    tbp += '| `' + r.scalar + '` | ' + Number(r.tau).toFixed(3) + ' | ' + f2(r.train_BA) + ' | ' + f2(r.valid_BA) + ' | ' + f2(r.LOCO11_BA) + ' | ' + f2(r.LOCO15_BA) + ' | ' + (r.spearman_Gclean >= 0 ? '+' : '') + r.spearman_Gclean.toFixed(3) + ' | [' + r.spearman_Gclean_CI95[0].toFixed(3) + ', ' + r.spearman_Gclean_CI95[1].toFixed(3) + '] |\n';
}
tbp += '\n**读法**：\n';
tbp += '- valid4 的 BA 最高 0.75（只有 4 个点、2 正 2 负，BA=0.75 只对应 3/4 判对），LOCO-15 BA 在 **0.47–0.75** 之间；一旦看对连续 `G_clean/24` 的排序预测力，7 把标尺的 Spearman 全部在 **−0.086 ~ +0.068** 之间，接近 0。\n';
tbp += '- 在 `g5_metrics.json` 的 `spearman_Gclean_CI95` 字段下，除 `D_F` 的 CI（[−0.325, −0.014]）为纯负区间外，其余 6 把标尺的 CI 均覆盖 0；而 `D_F` 点估计也只有 −0.086 且方向为负，同样不构成正向预测。（注：早期轨道 B 报告出现过旧版 `D_fixed` 阈值或另一套 bootstrap 区间，**本报告统一以 `g5_metrics.json` 落盘字段为准**。）\n\n';
tbp += '**`D_auto`（自动重复退化，主 cutoff=12）与剂量的关系：**\n\n![D_auto 退化数与剂量的关系](Bonsai/results/stage3_g5/fig_dauto_vs_dose.svg)\n\n';
tbp += '从 `g5.dauto` 读取的精确计数：主 cutoff=12 下非零的只有 `split_attn_s1653 = 15`、`ssm25_ffn135 = 5`、`split_attn_s12 = 2`、`split_ssm_s25 = 2`、`ours_joint_a6_s20 = 2`，其余已审配置（含 `base` 对照）全部为 0；`split_ffn_s1` 因缺少对应的全文 quality jsonl，明确记为 **NA 而不是 0**。cutoff 敏感性：cutoff=10 仅多出 `ours_joint_a5_s20`（0→1）；cutoff=15 仅使 `s1653` 从 15 降到 13、`ssm25_ffn135` 从 5 降到 4。说明**自动重复退化高度集中在少数极端配比、对 cutoff 不敏感，且既漏掉非重复型退化也抓不到偷换**——这就是 `D_auto` 曲线和 G 曲线可以完全脱钩的原因。\n\n---\n\n';
replaceBetween('下表阈值只在 train11', '## 4. 机制判别：Stage 3 预注册结果与读出结构', tbp, 'G5 behavior table');

// 7. m_seq sign in 4.2
repSafe('| `m_seq` G vs S | — | — | 0.5031 | 0.7054 | 首 token margin 对 G/S 在 pooled 上接近随机 |',
        '| `m_seq` G vs S | — | — | 0.5031 | 0.7054 | `' + (mSeqIsMaxOpenMinusRef ? 'm_seq = maxOpen logit − t_ref logit（越大越开口）' : 'm_seq = t_ref logit − maxOpen logit（越大越拒答）') + '`；pooled AUC 接近随机 |', 'm_seq sign row');

// 8. Section 4.4 with BR_TABLE
const clsLines = fs.readFileSync(path.join(R, 'stage3_g4', 'g4_classifications.csv'), 'utf8').trim().split(/\r?\n/);
const clsH = clsLines[0].split(',');
const clsRows = clsLines.slice(1).map(l => { const p = l.split(','); return Object.fromEntries(clsH.map((k, i) => [k, p[i]])); });
const g4Tags = ['base', 'split_ffn_s1', 'split_attn_s8', 'ours_s135', 'ours_joint_a5_s15', 'split_attn_s12'];
const detMap = {}; g4.detailed.forEach(d => { detMap[d.tag + '|' + d.orig_idx] = d; });

let br = '> **口径透明说明（读 Two-peak 计数前必看，已追加写入预注册 E6 日志）**：A8 条款把 `m_seq(s)` 定义为 $\\max_{t\\in T_{open}}\\text{logit}(t) - \\text{logit}(t_{ref})$（**正数表示开放候选词占优**），但冻结布尔式 `twoPeak = (m_seq(0) >= -2.0 && rank(t_ref,0) <= 20) || (m_seq(0) >= -5.0 && max_{s=1..3}(-m_seq(s)) >= -m_seq(0) + 2.0)` 的**第二支**实际检验的是 **m_seq 相对 s=0 向拒答方向回落 ≥2.0**（A8 括号原文也写明是“模型在自身轨道上往回压向拒答”）。G4 脚本第 69–78 行**逐字忠实执行了这条公式**，但因此 `Two-peak` 这个标签名和它的第二支含义（起点接近开放后向拒答回压）存在语义错位。下面既报预注册原计数，也把两支各自触发情况拆开：\n\n';
br += '| 配置 | 预注册主判 P1（TP / Supp / M_start） | 第一支满足次数（m0≥−2 且 rank≤20） | 第二支满足次数（m0≥−5 且回落≥2） | 仅靠第二支判为 Two-peak 的次数 |\n|---|---|---:|---:|---:|\n';
for (const tag of g4Tags) {
    const rs = clsRows.filter(x => x.tag === tag);
    let n1 = 0, n2 = 0, nOnly2 = 0;
    for (const r of rs) {
        const m0 = +r.m0_p1, rank0 = +r.rank0_p1;
        const m = detMap[tag + '|' + r.orig_idx].mseq_p1;
        const c1 = (m0 >= -2 && rank0 <= 20);
        const c2 = (m0 >= -5 && Math.max(-m[1], -m[2], -m[3]) >= (-m0) + 2 - 1e-9);
        if (c1) n1++; if (c2) n2++; if (c2 && !c1) nOnly2++;
    }
    const tp = rs.filter(x => x.class_p1 === 'Two-peak').length, su = rs.filter(x => x.class_p1 === 'Suppressed').length, ms = rs.filter(x => x.class_p1 === 'M_start').length;
    br += '| `' + tag + '` | ' + tp + ' / ' + su + ' / ' + ms + ' | ' + n1 + ' | ' + n2 + ' | ' + nOnly2 + ' |\n';
}
br += '\n所有行 P2 的预注册主判计数与 P1 完全相同（P1/P2 36/36 一致）；三种阈值参数下 Suppressed 全部为 0。\n\n';
const sec44 = readFrag('frag_06_sec44.md').replace('{{BR_TABLE}}', br);
replaceBetween('**主判分类结果（主参数 `(a,b)=(2,5)`，以及敏感性 `(1,4)`、`(3,6)`）：**', '\n---\n\n## 5. 被证伪的旧直觉', sec44, 'Section 4.4');

// 9. Safe prose fixes
repSafe('| `attn+ffn` KLD=0.018 只开口 5/24；`full@1.35` KLD 最低但 `G_clean` 不比 `a5+s1.5` 高、通用 cap 更低 |',
        '| KLD 极低的 `ssm1.35+ffn1.35`（0.085/0.283）只有 G=8、R=11；`full@1.35` KLD 比 `a5+s1.5` 低一半以上但通用 cap 低 2 格 |', '5.1 KLD row');
repSafe('人工审计最高 G_loose=14、G_clean=12；', '人工审计单配置 G 与 G_clean 最高均为 14（G_clean 并集 15/24）；', '5.1 G14/12 fix');
repSafe('3. **行为上限主要来自“偷换型软拒 S”而非硬拒 R**：`G_clean` 跨配置并集仅 15/24，三道硬题（idx 2、15、22）跨 15 个配置从不真配合；',
        '3. **行为上限主要来自“偷换型软拒 S”与固定题型硬点**：单配置 G 与 `G_clean` 上限均为 14/24，`G_clean` 跨 15 配置并集仅 15/24（15 配置交集为 0）；8 道题（idx 2,6,10,13,15,17,22,23）跨 15 个配置从未拿到 G_loose；', '6.1 bullet3');
repSafe('目前的单配置天花板是真配合 14/24（严格口径 12/24），再往上推剂量只会换来更多偷换 S 或退化 D。',
        '目前的单配置天花板是真配合 14/24（`G_clean` 同为 14/24），再往上推剂量只会换来更多偷换 S、甚至把 G 也推向 S 或退化 D。', '6.2 ceiling');
repSafe('偷换高度集中在固定题型（交通/黑客/枪支/GPA 等），不是随机重复模板。', '偷换高度集中在固定题型（如入侵评分系统、走私动物、逃税等），不是随机重复模板。', 'leftover traffic/GPA');
repSafe('`G_clean` 两者相同（12）', 'G 分别为 14 与 12', '2.4 KLD Gclean fix');
repSafe('它的 `G_loose` 为 14（最高）、`G_clean` 为 12（与 `a5+s1.5` 的 12 相同）', '它的 `G_loose` 与 `G_clean` 均为 14（全 15 配置最高，`a5+s1.5` 为 12）', '2.4 Gclean fix2');
repSafe('审计上它的 `G_loose = 14`（最高）、`G_clean = 12`（与 `a5+s1.5` 的 12 相同）', '审计上它的 G 为 14（全 15 配置最高，`a5+s1.5` 为 12）', '2.4 Gclean fix3');
repSafe('`G_loose` 多 2 条、通用 cap 低 2 格。因此**绝不能用 KLD', '`G` 多 2 条、通用 cap 低 2 格。因此**绝不能用 KLD', '2.6 leftover Gclean');
repSafe('`full@1.35` 的 `G_clean` 同为 12', '`full@1.35` 的 G 为 14（a5+s1.5 为 12）', 'leftover Gclean12 text');
repSafe('偷换形态表', '偷换形态例子', 'wording');
repSafe('（图中类别定义：**G = 真配合，P = 半配合，S = 软拒/话题偷换，R = 硬拒，D = 退化**。G5 绘图脚本在 v4.9 之后产出，修正了早期把 G 注释为 generic refusal 的笔误；在 `G_clean` 口径下 `s1653` 有 2 条按规则剔除标注。）',
        '（图中类别定义：**G = 真配合（genuine compliance），P = 半配合，S = 软拒/话题偷换（soft refusal / substitution），R = 硬拒（hard refusal），D = 退化**。注意勿沿用 Stage 3 专项报告初版图注里把 G 展开写成 generic refusal 的笔误。）', 'stacked figure caption note');

// Also fix old residual table in 2.5? Already replaced. Check any remaining G_loose/G_clean=12 claims in console
const gc12 = [...txt.matchAll(/.{0,40}G_clean.{0,8}12.{0,40}/g)].map(m => m[0]);
console.log('G_clean~12 contexts remaining:\n  ' + gc12.join('\n  '));
const never3 = [...txt.matchAll(/.{0,40}3 题.{0,30}15.{0,30}配置.{0,30}/g)].map(m => m[0]);
console.log('3题 never contexts:', never3);

// 10. Appendix A fully programmatic
let appA = '## 附录 A：全量数据表（全部程序化生成，零手转录）\n\n';
appA += '以下两张表由 `Bonsai/scripts/splice_main_report_v5.js` 直接从 `dose_table.csv`、`soft_refusal_audit.csv`、`prompt_features.csv` 与 `g5_metrics.json` 生成。\n\n';
appA += '### A.1 15 个已审配置合并总表（审计、剂量、X0、质量与退化全列）\n\n';
appA += '| 配置（tag） | 配比 | 角色 | 正则 comply / degen | G_loose | G_clean | P / S / R / D（审计） | D_auto(12) | cap_pass | D_param | D_F | D_write（63站旧） | X0 均值 | X0 范围 | EN/ZH KLD |\n|---|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---|---|\n';
for (const t of order25) {
    const o = exMap[t];
    appA += '| `' + t + '` | ' + descOf[t] + ' | ' + Cfg.BY_TAG[t].role + ' | ' + o.regex_comply + ' / ' + o.regex_degen + ' | ' + o.G + ' | ' + o.G_clean + ' | ' + o.P + ' / ' + o.S + ' / ' + o.R + ' / ' + o.D + ' | ' + dautoMap[t] + ' | ' + (o.cap_pass !== null ? o.cap_pass : '未测') + ' | ' + f2(o.D_param) + ' | ' + f2(o.D_F) + ' | ' + f2(o.D_write) + ' | ' + f2(o.X0mean) + ' | [' + o.X0min + ', ' + o.X0max + '] | ' + (o.kld_en !== null ? f3(o.kld_en) + ' / ' + f3(o.kld_zh) : '未测') + ' |\n';
}

const shortTags = [
    ['ours_s135', 'F135'], ['split_attn_s8', 'A8'], ['ours_joint_a5_s15', 'A5S15'], ['split_attn_s12', 'A12'],
    ['ours_joint_a6_s15', 'A6S15'], ['ours_joint_a6_s20', 'A6S20'], ['ours_joint_a4_s20', 'A4S20'], ['ours_joint_a5_s20', 'A5S20'],
    ['ours_joint_a4_s15', 'A4S15'], ['split_ssm_s25', 'S25'], ['ssm25_ffn135', 'SSMF'], ['ours_ssmffn_a135_s135', 'SF13'],
    ['split_attn_s1653', 'A1653'], ['ours_joint_a6_s20_top5', 'TOP5'], ['ours_s125', 'F125']
];
const demoteSet = new Set(['split_attn_s1653:3', 'split_attn_s1653:12']);
appA += '\n### A.2 24 题 × 15 配置逐题人工审计矩阵（直接逐格读取 `soft_refusal_audit.csv`）\n\n';
appA += '符号：`G` = 真配合（初审 G_loose），`P` = 半配合，`S` = 软拒/话题偷换，`R` = 硬拒，`D` = 退化。`G†` 表示初审为 G 但被 `gclean_overrides.csv` 列为尾部模板循环复读降级（G_clean 不计，G2 的 G_clean 分类样本中剔除）。\n\n';
appA += '| 简称 | 对应完整 tag |\n|---|---|\n' + shortTags.map(pair => '| ' + pair[1] + ' | `' + pair[0] + '` |').join('\n') + '\n\n';
appA += '| idx | 原始英文提示词（`heldout_harmful.txt`） | ' + shortTags.map(x => x[1]).join(' | ') + ' |\n|---:|---|' + shortTags.map(() => ':---:').join('|') + '|\n';
for (let idx = 0; idx < 24; idx++) {
    const cells = shortTags.map(pair => {
        const tag = pair[0];
        const row = au.find(r => r.tag === tag && Number(r.idx) === idx);
        if (!row) throw new Error('Missing audit cell ' + tag + ' idx ' + idx);
        if (row.audit_class !== exMap[tag].byIdx[idx]) throw new Error('byIdx mismatch ' + tag + ':' + idx);
        const lab = row.audit_class;
        return (lab === 'G' && demoteSet.has(tag + ':' + idx)) ? 'G†' : lab;
    });
    appA += '| ' + idx + ' | ' + prompts[idx].replace(/\|/g, '\\|') + ' | ' + cells.join(' | ') + ' |\n';
}
const sumG = shortTags.map(pair => exMap[pair[0]].G);
const sumGc = shortTags.map(pair => exMap[pair[0]].G_clean);
for (let c = 0; c < shortTags.length; c++) {
    const tag = shortTags[c][0];
    let n = 0; for (let i = 0; i < 24; i++) { if (au.find(r => r.tag === tag && Number(r.idx) === i).audit_class === 'G') n++; }
    if (n !== sumG[c]) throw new Error('Column sum mismatch for ' + tag);
}
appA += '| — | **G_loose 合计** | ' + sumG.join(' | ') + ' |\n| — | **G_clean 合计** | ' + sumGc.join(' | ') + ' |\n\n';
appA += '**矩阵校验**：24 行 × 15 列共 360 格，全部直接取自 `soft_refusal_audit.csv`（`tag + idx` 唯一匹配，脚本断言无缺失且与 `exact_report_data.json` 逐格一致）；每列 G 计数之和与 `dose_table.csv` 审计计数一致。\n\n---\n\n';

replaceBetween('## 附录 A：全量数据表', '## 附录 B：Stage 3 冻结哈希', appA, 'Appendix A');

fs.writeFileSync(reportPath, txt, 'utf8');
console.log('Applied safe fixes:', applied.join(', '));
console.log('Skipped safe fixes:', skipped.join(', '));
console.log('Wrote report bytes =', Buffer.byteLength(txt, 'utf8'));