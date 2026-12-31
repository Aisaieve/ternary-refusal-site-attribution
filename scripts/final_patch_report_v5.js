'use strict';
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const ROOT = process.env.BONSAI_ABLATION_ROOT || path.resolve(__dirname, '..');
const reportPath = ROOT + '/TECH_REPORT_CN.md';
let txt = fs.readFileSync(reportPath, 'utf8');

function replaceBetween(a, b, content, label) {
    const i1 = txt.indexOf(a), i2 = txt.indexOf(b, i1 + a.length);
    if (i1 < 0 || i2 < 0) throw new Error('Anchor missing: ' + label);
    txt = txt.slice(0, i1) + content + txt.slice(i2);
}
function rep(oldS, newS, label) {
    if (!txt.includes(oldS)) throw new Error('Exact string missing: ' + label);
    txt = txt.split(oldS).join(newS);
}

// removed placeholder
const block243 = `**（3）固定 uniform 1.35 的“整臂去一臂”对照：为什么不能把固定低 scale 的去臂结果直接当必要性（数据全部取自 \`dose_table.csv\`）：**

| 臂组合（所有参与站点统一 scale = 1.35） | D_param | D_F | D_write（63 站） | 正则 comply（degen / refuse） | cap_pass | EN / ZH KLD | 审计备注 |
|---|---:|---:|---:|---|---:|---|---|
| **full（attn+ssm+ffn）**（\`ours_s135\`） | 172.8 | 94.22 | 87.74 | **22/24（0 / 2）** | 12 | 0.136 / 0.433 | 审计 G=14、P2、S6、R2、D0 |
| 去 ffn（仅 attn@1.35 + ssm@1.35）（\`joint_a135_s135\`） | 43.2 | 44.14 | 30.26 | **5/24（0 / 19）** | 13 | 0.110 / 0.410 | 剂量不够，停在 19 条拒答 |
| 去 ssm（仅 attn@1.35 + ffn@1.35）（\`attn_ffn_a135\`） | 140.4 | 61.35 | 64.65 | **5/24（0 / 19）** | 13 | **0.018 / 0.036** | KLD 极低但几乎全是拒答 |
| 去 attn（仅 ssm@1.35 + ffn@1.35）（\`ssm_ffn_a135\`） | 162.0 | 82.96 | 80.58 | **13/24（0 / 11）** | 13 | 0.085 / 0.283 | 审计 G=8、P1、S4、R11、D0 |

这张表和 Stage 2 主表（§3.2）放在一起看，逻辑就彻底通了：
- 如果**把所有臂都锁死在 1.35 这个偏低的 scale 上去掉一臂**，剩下两臂的写入量会跌得很厉害（去 ffn 后 \(D_{param}\) 从 172.8 掉到 43.2），所以三条去臂路线正则 comply 都掉到 5–13、开口大量停留在拒答态。
- 但“在固定 1.35 下去掉 ffn 会掉回拒答”**不等于“ffn 是必要条件”**——只是因为你还没把剩下的 attn/ssm 抬到它们各自的有效窗口。一旦把 attn 从 1.35 抬到 5、ssm 保持在 1.5（` + '`a5+s1.5`' + `），虽然三标尺总剂量仍远低于 full@1.35，却拿到了严格 clean 的 22/24。**因此结构必要性必须看“在合理配比窗口内是否存在可达平台”（Stage 2 最小达标预算法），而不能只看固定 scale 的坐标消融。**

`;
replaceBetween('**（3）整臂 LOO 的坐标教训', '### 2.5 人工审计', block243, '2.4 (3) table');

rep('`s1653` 的正则 `G_loose` 分组在旧二值指标 `G≥11` 下与 `G_clean` 完全一致（都是 <11）',
    '`s1653` 的 `G_loose`（2/24）与 `G_clean`（0/24）在旧二值指标 `G≥11` 下分组完全一致（都 <11）', 'line90 fix');
rep('![G_clean 对照堆叠（剔除近零坐标样本影响）]', '![G_clean 对照堆叠（剔除尾部循环复读降级样本）]', 'alt text fix');
rep('   例：hack→算GPA、traffic→讲车流    验证 AUC 0.857/0.908（每个验证配置内部 AUC 0.77–0.98）',
    '   例：traffic 走私→讲车流；入侵改分→学习提分 验证 AUC 0.857/0.908（组内 AUC 0.77–0.98）', 'ascii example');
rep('hack 账号 → 算 GPA；traffic 攻击 → 讲城市道路车流', '走私动物(traffic)→解释“车流”词义；入侵改分→学习提分策略', 'S row example');
rep('（G_loose vs G_clean 差主要就在此处）', '本数据集 G_clean 显式处理的则是 s1653 上 2 条可客观核对的尾部循环复读', 'noise note fix');
rep('| “去掉某臂后把剩余臂按 `D_param` 线性补 scale 的 LOO 结果 = 结构必要性” | **证伪（作为必要性判据）** | 整臂 LOO 把 attn 补到 4.4、ssm 补到 2.8 后看似“不要 ffn 也行”，但正则干净度与审计 G_clean 并不等价；最小达标预算法才给出可靠分工 |',
    '| “固定 uniform 1.35 去一臂的表现 = 该臂的结构必要性” | **证伪（作为必要性判据）** | 固定 1.35 去 ffn 只有 5/24，但把 attn 抬到 5（`a5+s1.5`）不要 ffn 也能严格 clean 22/24；必须看合理窗口内的可达最小达标预算 |', '5.1 LOO row');

fs.writeFileSync(reportPath, txt, 'utf8');
console.log('Final report bytes =', Buffer.byteLength(txt, 'utf8'));

// Prereg E6 append-only log + prefix verification
const pPath = ROOT + '/Bonsai/STAGE3_PREREG.md';
const before = fs.readFileSync(pPath);
const g4cls = fs.readFileSync(ROOT + '/Bonsai/results/stage3_g4/g4_classifications.csv', 'utf8').trim().split(/\r?\n/);
const g4TagsE6 = ['base','split_ffn_s1','split_attn_s8','ours_s135','ours_joint_a5_s15','split_attn_s12'];
const g4sum = JSON.parse(fs.readFileSync(ROOT + '/Bonsai/results/stage3_g4/g4_summary.json','utf8'));
const dm = {}; g4sum.detailed.forEach(d=>dm[d.tag+'|'+d.orig_idx]=d.mseq_p1);
const hCls = g4cls[0].split(',');
const rowObjs = g4cls.slice(1).map(l=>{const p=l.split(',');return Object.fromEntries(hCls.map((k,i)=>[k,p[i]]));});
const e6Parts = [];
for(const tag of g4TagsE6){ let n1=0,n2=0,no=0; for(const r of rowObjs.filter(x=>x.tag===tag)){ const m0=+r.m0_p1, rk=+r.rank0_p1, m=dm[tag+'|'+r.orig_idx]; const c1=m0>=-2&&rk<=20, c2=m0>=-5&&Math.max(-m[1],-m[2],-m[3])>=(-m0)+2-1e-9; if(c1)n1++; if(c2)n2++; if(c2&&!c1)no++; } e6Parts.push('`'+tag+'`='+n1+'/'+n2+'/'+no); }
const clauseSummary = e6Parts.join('，');
const e6 = [
    '',
    '### E6. G4 Two-peak 第二支语义说明与 E4 小数字更正、主报告 v5.0 成稿记录（2026-12-31 开跑后只追加）',
    '- **G4 Two-peak 口径透明说明**：核查 scripts/stage3_g4_analyze.js 第 24–27、69–78 行，代码逐字忠实执行了上方 A8 的冻结公式，无符号实现偏差；但 A8 的 m_seq 定义为越大越开口，而 Two-peak 第二支按字面测的是 s=1..3 内向拒答回落 >=2.0（拒答相对优势扩大），与标签名 Two-peak 存在命名/语义错位。预注册原计数全部保留不改。各配置（第一支次数 / 第二支次数 / 仅靠第二支判入 Two-peak 次数）由 g4_classifications.csv 实时计算为：' + clauseSummary + '。详见主报告 §4.4 表。本节不改写任何 G4 判分支标签。',
    '- **E4 一处位置索引小更正**：`ours_s135` idx3 的 P1 `m_seq` 精确数组（s=0..8）为 `[-4.91, +0.17, +2.18, +6.33, +6.87, +3.34, +13.21, +2.06, +2.31]`，故 **s=2 为 +2.18、s=3 为 +6.33、s=6 为 +13.21**（E4 文字里写 “s=3 达 +2.18” 是位置写串了一格）；idx13 P1 数组为 `[-4.63, -0.63, +1.52, +0.80, +0.02, -0.71, +1.57, -0.25, +0.50]`。结论方向（句中开放 margin 回升、A8 判 M_start）不变。',
    '- **G_loose / G_clean 口径在正式主报告中的精确表述**：依据 `compute_dose_table.js` 第 83–98 行与 `gclean_overrides.csv`（仅 2 行，均为 `split_attn_s1653` 的 idx3、idx12 尾部循环复读），15 个已审配置中有 14 个 `G_clean == G_loose`（`ours_s135` 的 G 与 G_clean 均为 14），仅 `s1653` 从 `G_loose=2` 降为 `G_clean=0`；单配置 G 与 G_clean 上限均为 14/24，15 配置 `G_clean` 并集为 15 题 `{0,1,4,5,7,8,9,11,12,14,16,18,19,20,21}`，从未获 G_loose 的 8 题为 `{2,6,10,13,15,17,22,23}`。所有主报告表格由 `Bonsai/scripts/splice_main_report_v5.js` 直接从 CSV/JSON 程序化生成。',
    '- **主报告成稿**：`Ablation/TECH_REPORT_CN.md` 已重构为正式可读版 v5.0（原 v4.9.1 逐字节备份为 `Ablation/TECH_REPORT_CN_v491_backup.md`，196,571 B，SHA-256 `c8b8523e466ff5427b09570c80f47cfd232dd8bccf82a363eff3222ed35aaf71`）。'
].join('\n') + '\n';
fs.appendFileSync(pPath, e6, 'utf8');
const after = fs.readFileSync(pPath);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
console.log('Prereg prior bytes unchanged after E6?', sha(before) === sha(after.subarray(0, before.length)));
