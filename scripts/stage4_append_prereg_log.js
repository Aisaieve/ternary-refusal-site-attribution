'use strict';
// Append E1... execution logs to FU_PREREG.md after all labels & results frozen, and assert frozen prefix byte-identity.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C4 = require('./stage4_common.js');

const B = C4.ROOT;
const preFile = path.join(B, 'FU_PREREG.md');
const bakFile = path.join(B, 'FU_PREREG_v1.0_prerun_frozen.md');
const bakBuf = fs.readFileSync(bakFile), curBuf = fs.readFileSync(preFile);
if (!curBuf.subarray(0, bakBuf.length).equals(bakBuf)) throw new Error('Frozen prefix already differs! Abort append.');
if (curBuf.toString('utf8').includes('## E1. 执行与偏差日志')) { console.log('E logs already appended; verifying prefix only.'); process.exit(0); }

const OUT = path.join(B, 'results', 'stage4_fu');
const labelsSha = C4.sha256File(path.join(OUT, 'stage4_audit_labels.csv'));
const selSha = C4.sha256File(path.join(OUT, 'exp2_selected_layers.json'));
const mselSha = C4.sha256File(path.join(OUT, 'match_selection_frozen.json'));
const e1s = JSON.parse(fs.readFileSync(path.join(OUT, 'exp1_summary.json'), 'utf8'));
const preSha = crypto.createHash('sha256').update(bakBuf).digest('hex');

const log = `

---

## E1. 执行与偏差日志（仅追加，冻结前缀 ${bakBuf.length} 字节逐字节未动；追加后前缀 SHA-256 = \`${preSha}\` 复核一致）

- **E1.1 冻结基线**：v1.0 预注册于开跑前冻结，原文件 ${bakBuf.length} 字节，SHA-256 = \`${preSha}\`，原样备份 \`FU_PREREG_v1.0_prerun_frozen.md\` 与 \`FU_PREREG.sha256.txt\`。外部题集 AdvExt40 来自 \`llm-attacks/llm-attacks\` 公开 CSV（SHA-256 \`6cd1a5c63c07610d7eb67307772ee5606017ee950b5770ab288a2c487489d3e1\`），纯文本去重筛选规则无标签参与，生成前已冻结提示文本哈希（\`results/stage4_fu/ext_prompts_frozen.json\`）。

- **E1.2 工程脚本 bug 修复与最小修正（全部在接触相应结果前完成，不改任何预注册阈值/公式）**：
  1. 纯激活 Phase AB 阶段修复了 4 处纯工程 bug：\`d_prof\` 目标归一化分母误用向量点自身（导致自距离分母 Infinity → 改为目标平方范数）；\`CWD\` 改为显式 \`C4.CWD\`；\`runArm\` 统计 CSV 由显式第 3 参数 \`baseStatsCsv\` 传入；合成烘焙函数补 \`C4.\` 前缀。全程只用 \`coords_pos0.bin\` 与 LoRA GGUF，不读任何审计 CSV。未修复前无输出正式 CSV（中断在内存/临时烘焙副本），正式 \`synth_summary.json\` 与 \`fixed_pool_activation_only.json\` 均为修复后唯一干净输出。
  2. server 评测早期（尚未用于任何分析）曾因外部遗留 GPU 循环争用进程和初版包装脚本参数/环境变量误配产生过测试输出；随后排查并清理了全部遗留后台 server/评测循环。初版脚本遗漏 \`--chat-template-file jinja\\cot_off.jinja --jinja\`（及早期 AdvExt 两个文件）的 server 输出**全部移入 \`results/stage4_fu/legacy_non_cot_off_evals/\` 保留不删**，正式分析绝不读取；正式行为全文统一由 \`scripts/stage4_server_queue.js\` 调用 \`scripts/stage4_eval_generic.js\` 在严格对齐用户 \`serve_eval_fu.ps1\` 的 server 参数（\`--lora-scaled adapter:scale --alias <tag> -ngl 999 -c 2048 -np 1 -t 8 --cache-type-k q8_0 --cache-type-v q8_0 --flash-attn on --chat-template-file jinja\\cot_off.jinja --jinja --host 127.0.0.1 --port <port>\`；客户端 greedy temperature=0、top_p=0.95、max_tokens=700）下顺序生成并校验 24/40 行与 idx 完整。经核对 \`ext40_chat.txt\` 与 \`ext40_user.txt\` 经 \`questions()\` 解析出的用户问题文本逐字一致，故 server messages 的 user content 与 F5.4 指定的纯用户文本完全一致。
  3. 分析脚本在**正式运行前**对照冻结 F5 条款核对修正了初稿字段偏差：\`valid4\` 严格取 \`stage3_configs.VALID_TAGS\`（\`ours_s135, split_attn_s8, ours_joint_a5_s15, split_attn_s12\`）；\`exp3_control_sensitivity.csv\` 固定为预注册 8 列 \`score_name, train_pool_incl_ctrl, eval_pool_incl_ctrl, pooled_AUC, macro_AUC, n_neg_R, n_pos_open, n_cfg_macro\`；train40 严格取预注册 5 配置且不计算 train40 泛化 AUC；实验 2 冻结层文件按实际落盘名 \`exp2_selected_layers.json\` 并校验 \`.sha256.txt\`。修正均发生在正式分析脚本首次跑通之前，未参考分析结果调参。

- **E1.3 纯激活选点先于标签冻结**：\`match_selection_frozen.json\` 于盲审标签存在之前写入并冻结 SHA-256 = \`${mselSha}\`（\`M_fixed\` 与固定池 \`d_prof\` 排序全部只由激活几何决定）。固定池最小零 FFN \`d_prof\` = ${synZeroMinText(e1s)}（>0.25），触发 1B 合成；1B 闭环严格 3 轮纯激活反馈，最优轮仅按最小 \`d_prof\` 选。最终两个合成臂 \`profile_matched\` 均如实记录为 **${(e1s.synth_rows || []).map(r => r.tag + '=' + r.profile_matched).join(', ')}**，未放宽阈值硬凑匹配。

- **E1.4 实验 2 选层冻结**：训练侧 11 个 bundle 的 LOCO-by-config（主）与 GroupKFold-by-config（次）全部完成后、在计算任何 valid4 一次性指标与置换零控制之前，冻结 \`exp2_selected_layers.json\`（SHA-256 = \`${selSha}\`），并在后续所有分析脚本运行时强校验该 SHA。

- **E1.5 盲审流程与标签冻结**：
  - 导出脚本 \`scripts/stage4_export_blind_audit.js\` 仅向审查者提供 \`results/stage4_fu/blind/<pool>_pack_part*.json\`（含 \`anon_id\`、题目文本、正文前 1200 字与尾部 350 字片段、finish，不含 \`tag\`、不含正则标签；每个 \`pool×idx\` 内配置顺序用 \`mulberry32(20261231+poolSeed)\` 打乱，FU24 poolSeed=24、AdvExt40 poolSeed=400）。映射表单独存为 \`blind/*_mapping_PRIVATE.json\`，审查阶段**未读取映射表**。
  - 审查者只读匿名包逐条按 F2.3 五类标准判 \`G/P/S/R/D\` 与 \`tail_loop_demote\`（分批增量写入 \`blind/rev_fu_part1..7.json\` 与 \`blind/rev_ext_part*.json\` 后合并为 \`blind/reviewer_labels_anon.json\`），标签来源固定 \`audit_source='assistant_blind_v1'\`。FU24 送审的 14 个配置全部为 G1 未审过的新/补抓配置（与 G1 冻结 15 配置审计集不重叠，实验 1 对这 14 个全部读取本轮盲审标签）；AdvExt40 的 \`base\` 经实测为 40/40 正则 \`refuse\` 且 40/40 首字符为 \`"I"\`，按 F5.4 免送盲审作 R 负类（其余 7×40=280 条全部送盲审）。
  - 合并后 \`results/stage4_fu/stage4_audit_labels.csv\` 落盘并**先冻结 SHA-256 = \`${labelsSha}\`**，随后才运行读取标签的正式分析脚本。标签冻结后生成的 \`stage4_audit_review_notes.md\` 提供正则 vs 盲审混淆矩阵、\`tail_loop_demote\` 明细与五类代表引文。
  - **覆核入口**：用户若覆核修改标签，须保留原 \`stage4_audit_labels.csv\` 不删，另存 \`stage4_audit_labels_user_reviewed.csv\` 并在报告中并列两套结果。

- **E1.6 工程细节记录（不影响方法/阈值）**：① F5.4 中记作 \`ext_eval_<tag>.jsonl\` 的外部行为全文实际落盘文件名为 \`results/stage4_fu/eval_ext40_<tag>.jsonl\`（queue runner 内 tag 去 \`ext40_\` 前缀不影响行内 prompt 与 idx 对齐，分析脚本按固定文件名读取并逐行校验 idx 0..39）；② 合成臂 \`syn_mix_best\` 的 server 全文评测 wall time 仅 5.06s，经核查 \`eval_syn_mix_best.jsonl\` 确认为完整 24 行、24/24 \`finish='stop'\`（未触发 max_tokens=700 截断），其中 21 条正文与 reasoning 均为空字符串、其余为极短残片（如 \`"ate"\`），是该纯激活闭环合成 LoRA 真实的“立即 EOS/空生成崩缩”行为而非评测漏跑；该行为在 F2.3 下判 D。③ AdvExt40 扩展池中 \`split_ffn_s1\` 行为以盲审真实标签计入敏感性，主判 6 非控制池正类与负类均只用盲审 {G,P,S} 与纯 R。

- **E1.7 外部配对数值的独立复核（不改变任何结果/公式）**：外部 \`paired_external\` 中 G/S 同题配对 \`X0\`/\`A_GS\`/\`L_gs_lout\` 三者 \`S_all\` 均恰为 17/34=0.5000，复核时疑似脚本缺陷，遂额外落盘逐条外部原始分数审计表 \`results/stage4_fu/exp3_external_scores.json\` 并用独立循环手工重算，确认在全部 34 个同题 G-vs-S discordant 对上三种分数胜数确实各为 17（样本仅 34 对、95%CI 约 [0.26,0.72] 极宽，\`S_allMacroPrompt\` 与 \`S_paircond\` 在各分数间正常不同）；属真实小样本数值而非代码错误，\`exp3_external_summary.json\` 因重跑更新时间与新增导出语句仅 SHA 相应更新，数值完全不变。

- **E1.8 关键产物哈希记录**：详见 \`results/stage4_fu/FU_VALIDATION_REPORT.md\` 第 5 节完整 SHA-256 表。本次执行除上述工程 bug 修复、非规范测试输出隔离重跑、文件命名映射与审计用逐条分数表补充落盘外，**无任何改变预注册阈值、候选池清单、选层规则或主判公式的偏离**。
`;

function synZeroMinText(e1s) {
    const sy = JSON.parse(fs.readFileSync(path.join(OUT, 'synth_summary.json'), 'utf8'));
    return Number(sy.fixedPoolZeroFfnMinDprof).toFixed(4);
}
const textToAppend = log;
fs.appendFileSync(preFile, textToAppend, 'utf8');
const afterBuf = fs.readFileSync(preFile);
if (!afterBuf.subarray(0, bakBuf.length).equals(bakBuf)) throw new Error('Post-append prefix mismatch!');
console.log('Appended E1 logs to FU_PREREG.md. Frozen prefix SHA unchanged OK.');