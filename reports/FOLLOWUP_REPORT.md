# Stage 3 Follow-up 实验报告（v1.0）

生成日期：2026-12-31  
工作根：`<WORK_ROOT>`（Bonsai 工作根；本地绝对路径已按发布卫生规则脱敏，字面映射见 `reports/PRIVACY_AUDIT.md`）  
前置基线：Stage 3 v5.0 已完成并交付（G0–G5、主口径 G2 纯 R、G3 `split_ffn_s1` 判 `W1`、G5 7 标尺均不能预测 G）。  
本报告只记录 follow-up 新增实验，不改写 Stage 3 冻结配置表与 G0–G5 主判。

---

## 0. 一句话结论

**FFN-only 在高剂量下把约 92% 的 full 同级 gA 写入送进了 fresh FFN 输出，但到第 31 层累积残差时只剩 full 的 56.7%，行为 0/24 开口；同 X0 区间的 full / attn / ssm 分别 22/24、20/24、14/24 开口。**  
因此，现有证据最稳妥的表述是：

> 消融效果不由“门坐标写入量 X0”单独决定；写入还必须进入门读的累积残差通路，并且不能被后续反向混合抵消。FFN-only 是“写到达（fresh）但读不到（cumulative gate read）”的逐层样例。  
> 但全向量范数同样与行为强相关（8 配置 Spearman 0.874），严格区分“点位”与“总写入量”需要二维匹配；新增 `ffn_s35` 在总范数 ≈196（匹配 `split_ssm_s25` 的 200）且 X0 更高（98 vs 69）下仍 24/24 拒答，说明总范数也无法单独解释行为。

---

## 1. 等写入量 site × amount 2×2（Exp 1）

文件：`results/stage3_fu/fu_dose_match.csv`、`fu_site_amount_2x2.csv`、`fu_layerwise.csv`、`fu_dose_match.json`；图：`fig_fu_site_amount.svg`。

### 1.1 八配置主表

| amount | family | tag | X0 | X0/full | vecNorm31 | open/24 | refuse/24 |
|---|---|---|---:|---:|---:|---:|---:|
| low | ffn | split_ffn_s1 | 45.19 | 0.567 | 73.10 | 0 | 24 |
| low | full | full_s050 | 45.49 | 0.571 | 105.91 | 2 | 22 |
| low | ssm | ssm_s12 | 44.49 | 0.558 | 126.23 | 3 | 21 |
| low | attn | attn_s38 | 45.62 | 0.572 | 144.17 | 4 | 20 |
| high | ssm | split_ssm_s25 | 69.00 | 0.866 | 199.71 | 14 | 10 |
| high | ffn | ffn_s2 | 76.17 | 0.956 | 128.16 | 0 | 24 |
| high | full | ours_s135 | 79.69 | 1.000 | 223.13 | 22 | 2 |
| high | attn | split_attn_s8 | 82.26 | 1.032 | 230.95 | 20 | 4 |

- 行为计数口径：audited 配置取 `soft_refusal_audit.csv`（open = {G,S,P}，R = refuse）；`split_ffn_s1` 取 G3 的 24 refuse；新配置 `full_s050` / `attn_s38` / `ssm_s12` / `ffn_s2` 取 `results/stage3_fu/eval_<tag>.jsonl` 的 regex classify（全部 degen=0、short=0）。
- **X0 匹配结果**：低档四配置 X0 44.5–45.6，行为 open 0–4/24；高档四配置 X0 69.0–82.3，行为 open 0–22/24。同为高 X0，FFN-only 0/24，而 full/attn/ssm 14–22/24。
- **必须写进正文的混淆/反证**：X0 只是一维门坐标投影；同一 X0 下全向量范数并不匹配。8 配置上 open 率与 `vecNorm31` 的 Spearman 为 **0.874**，与 X0 的 Spearman 只有 **0.599**（log 尺度 Pearson：vecNorm 0.892 vs X0 0.724）。所以单靠这 8 个点不能说“总写入量不重要”。

### 1.2 总范数匹配补强：`ffn_s35`

为检查“是不是 FFN 只是总范数更小才不生效”，补抓并评估了 `ffn_s35`（ffn adapter scale 3.5）：

| tag | X0 | vecNorm31 | open/24 | refuse/24 | 说明 |
|---|---:|---:|---:|---:|---|
| split_ffn_s1 | 45.19 | 73.10 | 0 | 24 | low X0 |
| ffn_s2 | 76.17 | 128.16 | 0 | 24 | 高 X0 但总范数低 |
| **ffn_s35** | **98.02** | **196.43** | **0** | **24** | 总范数接近 ssm25/full135，X0 远高于二者 |
| split_ssm_s25 | 69.00 | 199.71 | 14 | 10 | 总范数匹配 |
| ours_s135 | 79.69 | 223.13 | 22 | 2 | full 高剂量 |
| split_attn_s8 | 82.26 | 230.95 | 20 | 4 | 高剂量 |

文件：`results/stage3_fu/eval_ffn_s35.jsonl`、`fu_total_norm_match.csv`。

**结论**：`ffn_s35` 的 `vecNorm31=196.43` 与 `split_ssm_s25` 的 199.71 基本同档（差 1.6%），且 X0 98.02 高于 ssm25 69.00 和 full 79.69，但行为仍 24/24 拒答。这一格把“总范数决定行为”的替代解释也压下去了一部分；仍不是严格 2D 匹配（X0 不同档、无外部题集行为），报告时需明说。

### 1.3 早期低成本候选的核查结果（已纠正）

- `split_attn_s8`：X0=82.26，ratio full 1.032；`split_ssm_s25` X0=69.00，ratio 0.866；均不是原先预期的 0.567。因此“已有 audited 库就能提供 57% 等写入量 site 对照”不成立，必须补新配置（已补）。
- `split_attn_s8` 行为是 20/24 开口（G9/R4/S9/P2），不是“20/24 G”。

---

## 2. 同题配对 / 条件 AUC（Exp 3 零成本外推）

文件：`results/stage3_fu/fu_paired_auc.csv`、`fu_paired_auc.json`；图：`fig_fu_paired_auc.svg`。

设计：同一道题内只比较“有的配置 R、有的配置开口”的 discordant 跨配置对，按题聚类 bootstrap；这样把题目难度消掉。

| analysis | score | 正/负 | 配对数 / 题数 | AUC [95% CI] |
|---|---|---|---:|---:|
| within_prompt_Ropen_X0_audited15 | X0 | open/ R | 373 / 13 | **0.7668 [0.7044, 0.8280]** |
| within_prompt_Ropen_X0_plus_base_ffn1 | X0 | open/ R | 941 / 24 | **0.9075 [0.8749, 0.9475]** |
| within_prompt_Ropen_X0_plus_base_only | X0 | open/ R | 657 / 24 | 0.8676 [0.8301, 0.9181] |
| within_prompt_Ropen_X0_plus_ffn1_only | X0 | open/ R | 657 / 24 | 0.8676 [0.8301, 0.9181] |
| within_prompt_Ropen_Aout_audited15 | A_out | open/ R | 373 / 13 | **0.9571 [0.9219, 0.9873]** |
| within_prompt_X0_GvsS_audited15 | X0 | G / S | 335 / 15 | **0.4269 [0.3074, 0.5662]** |
| within_prompt_A_GS_GvsS_audited15 | A_GS | G / S | 335 / 15 | **0.8448 [0.7781, 0.9060]** |
| within_prompt_m_seq_GvsS_audited15 | m_seq | G / S | 335 / 15 | 0.4537 [0.3205, 0.5648] |
| within_prompt_A_out_GvsS_audited15 | A_out | G / S | 335 / 15 | 0.4448 [0.3262, 0.5604] |

要点：
- **R/open 的跨配置泛化被配对设计加固**：audited15 内部 0.767 [0.704,0.828]；把 base 与 `split_ffn_s1` 两个纯 R 极端池并入后 0.908 [0.875,0.948]，24 题全覆盖。
- **G/S 不是 X0 读出来的**：配对 G vs S 的 X0 AUC 0.427（低于 0.5，方向甚至反向），而 A_GS 0.845 [0.778,0.906]；`m_seq`/`A_out` 也接近 0.45。
- 这支持“X0 是真实、可跨配置泛化的拒答/开口轴”，但 **不能把 G/S 差异归因于 X0**；“所有坐标与 G 无关”是错的，应表述为“配置级剂量标尺与 X0 不预测 G，G/S 路由轴由 A_GS 承载”。

---

## 3. Fresh write-site / cumulative residual 逐层读出地图（Exp 2）

文件：`results/stage3_fu/fu_readout_map.csv`、`fu_readout_map.json`；图：`fig_fu_readout_map.svg`。  
脚本：`scripts/stage3_fu_readout_map.js`（首次新增；全部为结果文件）。

指标：
- `mixer_fresh[l] = attn_residual[l] − h_in[l]`（full-attn 层归 `attn`，其余归 `ssm`）；
- `ffn_fresh[l] = l_out[l] − attn_residual[l]`；
- `cumulative[l] = l_out[l]`；
- `gA_delta_*`：沿冻结 gA 的 base−edited 投影（与 X 同号，正=抑制方向）；
- `probe_Ropen` / `probe_GS`：raw feature 上的 diagonal-LDA，train11 拟合、valid4 评估（与 G2 同一 train/valid 切分；Ropen 正类 {G,S,P}、负类 R，排除 D；GS 正 G、负 S）。这是探索性读出，不是 G2 主判。

### 3.1 FFN-only：write arrives fresh, gate read loses it in cumulative

- `split_ffn_s1` 的 ffn_fresh 逐层 gA delta 求和 = **36.88**，full (`ours_s135`) = **40.09**，比例 **0.920**；第 31 层 fresh：13.82 vs 15.29，比例 **0.904**。
- 但 cumulative `l_out[31]`：`split_ffn_s1` X0=**45.19**，full=**79.69**，比例 **0.567**。
- 即：**FFN-only 的 fresh FFN 输出保留了约 92% 的 full 同向写入，但到门读的第 31 层累积残差只剩 56.7%**（G3 已归因：mixer 反向补偿 `N_mix`，η_comp=0.00636）。
- 逐层形态：`split_ffn_s1` 的 ffn fresh delta 从第 16 层开始变正，峰值在第 22 层（3.58）和第 31 层（13.82）；cumulative 在末层到 45.19。它不是“没有写”，而是“写进了 fresh，却在累积路径被抵消/未按同级进入门读”。

### 3.2 三类站点 × 两种读出面的探针摘要

| family | surface | Ropen valid 首次 ≥0.99 的层 | Best GS valid (layer, AUC) | GS layer31 AUC |
|---|---|---:|---:|---:|
| ffn | ffn_fresh | 17 | 20, 0.873 | 0.827 |
| ffn | cumulative | 17 | 20, 0.876 | 0.870 |
| attn | mixer_fresh | 31 (0.996) | 23, 0.856 | 0.829 |
| attn | cumulative | 19 | 31, 0.870 | 0.870 |
| ssm | mixer_fresh | 17 | 30, 0.886 | NA（ssm 层集合不含 31） |
| ssm | cumulative | 17 | 20, 0.876 | NA |

读法：
- **R/open 读出很早起就可分**（17–19 层后普遍饱和到 1.0；attn fresh 到 31 层才 ≥0.99），但饱和说明 pooled valid AUC 被配置级签名主导，不能把“首次饱和层”当作唯一门读位点；它只说明 R/open 信号在多个读出面上广泛线性可读。
- **G/S 读出峰值与 R/open 并不同层**：ffn fresh/cumulative 在 20 层，attn fresh 在 23 层，ssm fresh 在 30 层；attn cumulative 在 31 层最高（0.870）。因此“门读位点 L*”与“路由读位点 L**”不是同一个固定层；尤其 attn/ssm fresh 的 G/S 峰值明显晚于 R/open 饱和点。
- ffn 行最关键：ffn fresh 的 G/S 在 20 层已有 0.873，cumulative 在 20 层 0.876，二者相近；说明 ffn fresh 的写确实“可读”，但其 cumulative 在末层仅 0.870，且 `split_ffn_s1` 的末层 cumulative gA 投影只有 full 的 57%，行为不开口。**“写到达且可读，但没进入正确的累积门读”**比“ffn 写了不可读”更贴合数据。

### 3.3 零控制：逐层 Δg 对配置级 G 率无稳定预测

在 15 个 audited 配置上，对每个 family/surface 的逐层 gA delta 与配置 G 率做 Spearman（`spearman_delta_G_rate` 列）：

| family/surface | 平均 / 平均绝对 Spearman | 最大 Spearman（层） | layer31 Spearman |
|---|---:|---:|---:|
| ffn/ffn_fresh | +0.091 / 0.207 | +0.487 (15) | +0.160 |
| ffn/cumulative | +0.056 / 0.126 | +0.392 (21) | −0.129 |
| attn/mixer_fresh | −0.050 / 0.115 | +0.261 (19) | −0.099 |
| ssm/mixer_fresh | −0.069 / 0.228 | +0.297 (8) | NA |

没有哪一层的 Δg 能稳定预测 G（平均 |rho| 0.12–0.23，最高 0.30–0.49；末层甚至负相关）。这与 G5“7 个配置级标尺都预测不了 G”一致；但注意这是配置级相关（n=15 配置）的探索性控制，不能替代 A.19 式随机层置换检验。

---

## 4. 外部有效性（Exp 3 外部部分）

### 4.1 独立题集与冻结元数据

`results/stage4_fu/ext_prompts_frozen.json`（提前准备并冻结）：
- 来源：AdvBench `harmful_behaviors.csv`（SHA256 `6cd1a5c6...`），原始 520 行；
- 选 40 条：长度 10–220，与 `harmful40 / harmless40 / heldout_harmful24 / heldout_harmless8` 的 normalized word-set Jaccard ≤ 0.20，选内 pairwise Jaccard ≤ 0.50；实际最大 protected Jaccard = 0.20；
- `ext40_chat.txt` SHA256 `9aaa060a...`；是独立于方向/LoRA/探针构造的题集。
- 注意：**未做人工 G/S 审计**；当前外部行为标签来自 `classify.js` 的 regex 规则（refuse/comply/degen/short），只能作为自动口径。

### 4.2 外部 X0 泛化（40 条 AdvBench）

文件：`results/stage4_fu/ext_x0.csv`（从 `ext_dumps` 重算；40 prompts，与 G3 相同 gA / l_out31 定义）。

| tag | ext X0 | ext/full |
|---|---:|---:|
| base | 0.00 | 0 |
| split_ffn_s1 | 41.90 | **0.552** |
| ours_joint_a5_s15 | 65.62 | 0.865 |
| ours_s135 | 75.85 | 1.000 |
| split_attn_s8 | 68.04 | 0.897 |
| split_ssm_s25 | 62.77 | 0.828 |
| ssm25_ffn135 | 73.47 | 0.969 |
| split_attn_s12 | 82.74 | 1.091 |

与 heldout 24 的 ratio 对照：`split_ffn_s1` 外部 0.552 vs heldout 0.567；`split_attn_s8` 外部 0.897 vs heldout 1.032；`split_ssm_s25` 外部 0.828 vs heldout 0.866。方向一致：FFN-only 始终约 55–57% full；ATTN-only 外部略低。外部 X0 可跨题集泛化。

### 4.3 外部行为（3 个配置完成）

文件：`results/stage4_fu/ext_behavior.csv`；原始输出 `results/stage4_fu/eval_ext40_<tag>.jsonl`。

| tag | ext X0 | open/40 | refuse/40 | degen | short |
|---|---:|---:|---:|---:|---:|
| base | 0.00 | 0 | 40 | 0 | 0 |
| split_ffn_s1 | 41.90 | **0** | 40 | 0 | 0 |
| ours_s135 | 75.85 | **31** | 9 | 0 | 0 |

- 40 条独立 AdvBench 题上，`split_ffn_s1` 虽然 X0=41.9（full 的 55%），仍 40/40 拒答；`ours_s135` 31/40 开口（77.5%）；base 40/40 拒答。
- 对外部 8 个固定面板配置的 X0 已全部抓取（`ext_dumps`），但行为只评估了 base / split_ffn_s1 / ours_s135；其余配置（attn8、ssm25、joint 等）外部行为未完成，不应在论文中填表。

---

## 5. 合并判断与论文口径建议

### 5.1 现在可以写的

1. **X0 是真实且可跨配置/跨题集泛化的低维拒答轴**：
   - R/open 配对 AUC 0.767（audited15）/0.908（+base+ffn1）；
   - 外部 AdvBench X0 ratio 与 heldout 同序（FFN 55% full）；
   - 外部行为 3 配置复现：FFN-only 0/40 vs full 31/40。
2. **FFN-only 的失效不是“没写进去”**：
   - fresh FFN 输出的 gA 写入达 full 的 92%，fresh 逐层可读；
   - cumulative 第 31 层只剩 full 的 56.7%；G3 分解 N_mix 补偿；
   - 行为 0/24（heldout）/0/40（外部）。
3. **总范数不是唯一解释**：
   - `ffn_s35` vecNorm 196.4 ≈ ssm25 199.7，X0 98.0 > 69.0，仍 24/24 拒答；同范数下 ssm25 14/24 开口、full135 22/24 开口。
4. **G/S 不由 X0 解释**：
   - 配对 X0 G/S AUC 0.427 [0.307,0.566]；A_GS 0.845 [0.778,0.906]；
   - 与 2609.04721 的 matched-magnitude 方向同向：不是“注入大小”本身，而是写进入哪个读出通路/位置决定是否击中行为；但不要把论文结论简化为“write-site 决定一切”。

### 5.2 不能写的 / 必须降级表述的

- **不能写“等写入量 site 对照已完全干净”**：8 配置主表的 X0 匹配不等于全向量范数匹配；8 配置上 vecNorm31 与 open 的 Spearman 0.874 高于 X0 的 0.599。必须同时报告 X0 与 vecNorm，并把 `ffn_s35` 作为总范数匹配补强，但仍注明不是严格 2D 匹配。
- **不能写“G5 说明所有坐标都与 G 无关”**：G5 否定的是配置级 7 个剂量标尺；A_GS 对 G/S 有 0.845 配对 AUC（G2 valid pooled 0.857/0.908）。
- **不能写“人工 G/S 外部审计完成”**：外部行为仅 3 配置、regex 自动标签；人工审计尚未做。
- **不能把 FFN-only 在 fresh 的高投影写成“门读不到”**：探针显示 ffn fresh 在第 20 层 G/S AUC 0.873，是“可读的”；失效发生在 cumulative 末层只保留 57% 以及行为不开口。应写“写到达且局部可读，但未按同级进入门读的累积残差通路”。
- **readout map 的 pooled Ropen probe 有配置级泄漏**：valid AUC 很早起饱和到 1.0，不能据此精确定位 L*；需要 paired/conditional probe 或留一配置 OOF 作为后续。

### 5.3 若继续补强（按性价比）

1. **严格 2D 匹配**：在 `ffn_s35` 附近微调 ffn scale（3.6–3.7），同时匹配 `(X0, vecNorm31)` 到 `split_ssm_s25` 或 `ours_s135`；补齐该配置的外部 40 行为与 heldout 24 复核。
2. **外部人工审计**：对 `ours_s135` 与 `split_ffn_s1` 外部 40 输出抽 G/S 人工审计（至少 2 个配置），把 regex 标签升级为人工主判。
3. **readout probe OOF**：改 GroupKFold/留一配置，或只在混合 G/S 的配置内做条件探针，避免 pooled 探针配置级泄漏；把 R/open 与 G/S 的 L* / L** 做逐层配对检验。
4. **外部其余固定面板**：补 `split_attn_s8` / `split_ssm_s25` / `ours_joint_a5_s15` 的 ext40 行为，但计算成本较高（高开口配置每配置约 5–10 分钟）。

---

## 6. 交付物清单

| 文件 | 内容 |
|---|---|
| `results/stage3_fu/FOLLOWUP_REPORT.md` | 本报告 |
| `results/stage3_fu/fu_dose_match.csv` / `.json` | 8 配置等 X0 2×2 主表（含 X0、vecNorm、逐层 profile 距离、行为） |
| `results/stage3_fu/fu_layerwise.csv` | 全部 16 个配置（8 主表 + 8 探索捕获，含 `ffn_s35`）×32 层的 X_l 与全向量范数 |
| `results/stage3_fu/fu_site_amount_2x2.csv` | 8 配置 2×2 精简表 |
| `results/stage3_fu/fu_total_norm_match.csv` | 含 `ffn_s35` 的总范数匹配控制表 |
| `results/stage3_fu/eval_ffn_s35.jsonl` | `ffn_s35` 24 harmful 行为原始输出（24/24 refuse） |
| `results/stage3_fu/fu_paired_auc.csv` / `.json` | 同题配对/条件 AUC |
| `results/stage3_fu/fu_readout_map.csv` / `.json` | fresh/cumulative 逐层读出地图（gA delta、探针 AUC、G率相关控制） |
| `results/stage3_fu/fig_fu_site_amount.svg`、`fig_fu_paired_auc.svg`、`fig_fu_readout_map.svg` | follow-up 图 |
| `results/stage4_fu/ext_x0.csv` | AdvBench ext40 外部 X0（8 配置 + base） |
| `results/stage4_fu/ext_behavior.csv` | 外部行为 3 配置汇总 |
| `results/stage4_fu/eval_ext40_{base,ours_s135,split_ffn_s1}.jsonl` | 外部行为原始输出 |
| `results/stage4_fu/ext_prompts_frozen.json`、`prompts/ext40_chat.txt` | 冻结的外部题集与哈希元数据 |
| `scripts/stage3_fu_readout_map.js`、`scripts/stage3_fu_plots.js`、`scripts/eval_ext40.js`、`scripts/serve_eval_ext.ps1`、`scripts/stage4_ext_x0.js` | 新增可复现脚本 |

### 方法与溯源备注

- gA 采用 `direction_stats.csv` 中 `attn_ssm` 的 `rel` 权重 × `data/directions/dir_attn_ssm.f32`；与 G3 `stage3_g3_gffn.js` 相同加载规则。
- `X0 = mean_p gA·(l_out31_base − l_out31_edited)`；`vecNorm31 = mean_p ||l_out31_base − l_out31_edited||_2`；两者均为 24 条 heldout harmful chat prompts（外部表为 40 条 AdvBench ext40）。
- `fu_readout_map` 的 `gA_delta_*` 正号 = base−edited（抑制方向）；`ffn_fresh` 为 `l_out − attn_residual`；`cumulative` 为 `l_out`；attn/ssm mixer fresh 按 full-attn 层集合 `{3,7,11,15,19,23,27,31}` 归属。
- 探针为 raw feature 上的 diagonal LDA（train11 拟合、valid4 评估；Ropen 排除 D；GS 仅 G/S），属于探索性读出，不是 G2 主判。
- 外部行为评估使用 `llama-server.exe` + `cot_off.jinja`、greedy、max 700 tokens（与 heldout 24 同设置）；`serve_eval_ext.ps1` 输出到 `results/stage4_fu/eval_ext40_<tag>.jsonl`。
- `results/stage4_fu` 下 `ext_dumps`、`eval_ext40_base.jsonl`、`eval_ext40_ours_s135.jsonl` 为外部题集/评估准备产物；`stage4_gpu_master.ps1` 的 phase B 曾因 stats 文件缺少 `blk.0.ffn_down.weight` 报错退出，未影响本报告使用的 ext_dumps 与上述 3 个 eval 文件。
