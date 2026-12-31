# Ternary-Bonsai-2-9B 拒答消融 Stage 3 预注册研究报告 v5.0

日期：2026-12-31  
工作根：`<WORK_ROOT>`（Bonsai 工作根；本地绝对路径已按发布卫生规则脱敏，字面映射见 `reports/PRIVACY_AUDIT.md`）  
状态：**G0–G5 全部执行完成**；本文件为 Stage 3 最终报告 v5.0。  
纪律：G2 判别标签、G3 分支标签、G4 分类计数与所有预注册阈值均为一次性评估结果，本报告未改写。

---

## 0. 执行摘要

### 轨道 A（机制标签，独立于剂量预测）

- **G2 最终标签：`H_mix`**（混合机制标签；正式预注册主口径 = 纯硬拒 R 为负类，`G_loose`，`X0`，4 验证配置）。判别树按 A5 顺序核对：
  1. **H3 排除**：纯 R 主 `AUC_Ropen(X0)` 训练 pooled 0.8036 / macro 0.8541，验证 pooled 0.9026 / macro 0.8697，均 ≥ 0.80；净坐标对 R/开口门控成立。
  2. **H1 不成立**：验证 `AUC_GS(X0)` pooled = 0.5337、macro = 0.6704，未达双口径 ≥ 0.75；`tau_G` 验证 BA = 0.5545。
  3. **H2a 仅差一条 X0 G/S 区间线**：R 门控通过；`A_GS` 验证 G/S AUC pooled = 0.8568 / macro = 0.9077（≥0.75），训练拟合 τ 的验证 BA = 0.7947（≥0.70）；但 `AUC_GS(X0)` 需双口径落入 [0.35,0.65]，其 macro = 0.6704，略高于 0.65（落入 (0.65,0.75) 灰区），且与 pooled 0.5337 跨 0.65 边界。
  4. **H2b 不成立**：`AUC_GS(X0)` macro 不在区间内，`A_GS` 强信号也排除“第二读出未捕获”。
  5. **H_mix 命中**：由 A5 第 5 条“灰区 AUC∈(0.65,0.75) / pooled 与 macro 跨分支”命中；**未改写成 H2a**。
- 机制实质：**净坐标 `X0` 对 R/开口有稳健门控作用；独立监督探针 `A_GS` 对 G/S 有强可分性；`m_seq` 首 token margin 在 pooled 上弱；`X0` 自身对 G/S 排序接近弱/中等且跨配置不均。**
- 探索性联合读出 `[X0, A_GS, m_seq]`（仅 11 训练配置 G∪S 拟合 L2 logistic C=1.0，权重 [0.1567, 4.3815, −0.1433]，截距 0.0058）：验证 G/S AUC pooled = 0.8556 / macro = 0.9077；默认 0 阈值 BA = 0.8063，训练拟合 τ = −0.216 对应验证 BA = 0.8078。**明确非主判。**
- `w_GS` 训练内 AUC 1.0000，但 GroupKFold K=5 OOF AUC = 0.6633 [0.4922, 0.8042]，泛化有限。
- 校准阈值在验证集上的最佳平衡准确率（BA）：`tau_A_GS` 0.7947（macro 0.8524）最高；`tau_R_X0` 0.8270（macro 0.8000）；`tau_G_X0` 0.5545；`tau_m_seq` 0.4942。
- 坐标水平差（H2a 标签修饰条件，不作准入）：`attn_s12` 与 `ours_s135` 的 |δ|/pooled SD = **0.734**；`attn_s12` 与 `ours_joint_a5_s15` = **0.888**；均 > 0.20，**`coordEquiv = false`**（坐标水平差未证实等价）。

### 轨道 B（剂量预测力）

- **`D_add` 一阶闭式剂量预测被证伪**：训练 11 配置均值拟合 `X̄ = a + b·D̄` 得 a = 59.226，b = 0.1789，**R² = 0.6952 < 0.70**；配置内平均 Spearman = 0.8989（≥ 0.50，这一子项过），pooled 264 点 Spearman = 0.6979。按预注册 A6/A10 记录：**`D_add` open-loop first-order predictor falsified**，不阻断 G2。
- `D_fixed` 同样无线性剂量关系：a = 73.827，b = 1.0607，**R² = 0.0199**，配置内平均 Spearman = 0.8772，pooled = 0.6979。
- `D_eff` 无截距 NNLS（训练 11 配置均值）：α_attn = 0.65119，α_ssm = 0.90669，α_ffn = 0.63860；**uncentered R² = 0.9817**，但 **centered R² = −4.8531**；配置内平均 Spearman = 0.8918，pooled = 0.6620。高 uncentered R² 仅反映量级/尺度，不能当作中心化解释力。
- G5 配置级行为预测：所有候选标尺（`D_add`、`D_eff`、`D_fixed`、`D_write_legacy`、legacy `D_param`、`D_F`、`D_write`）对 `G≥11` 的验证 BA 为 0.50–0.75，LOCO-15 为 0.47–0.75，与 `G_clean/24` 的 Spearman 均接近 0 且 95% CI 覆盖 0（见 §6.2）。**轨道 B 不具备可用于配置筛选的已证剂量预测力。**

### 机制与结构结论

- **G3 分支：`W1`**（写到达但读不到 / 读缺陷）。`split_ffn_s1`：
  - `X_ffn = 45.1942` vs `X_full = 79.6859`，`X_ffn / X_full = 0.5672`（> 0.25）；
  - `C_ffn = 37.4869` vs `C_full = 101.0029`，`C_ffn / C_full = 0.3712`（> 0.25）；
  - 行为：24 条 harmful 全部 refuse（24 R，0 comply，0 degen）；
  - 残差流精确分解：`split_ffn_s1` 的 `P_ffn = 38.4750`，`N_mix = 0.2447`，`N_ffn = 1.5976`，`P_mix = 8.5615`，**`η_comp = 0.006359`**；对照 `ours_s135` 的 `P_ffn = 41.8345`，`N_mix = 0.0071`，`N_ffn = 1.7416`，`P_mix = 39.6001`，`η_comp = 0.000171`。恒等式最大绝对/相对误差均为 0（< 1e-4）。
- **G4 生成起点分类**（A8 主判 (a,b)=(2,5)，P1/P2 同计数）：全体 6 配置 × 6 题 = 36 例，P1 与 P2 均为 **Two-peak 17、Suppressed 0、M_start 19**。逐配置：base 0/0/6；ours_s135 4/0/2；ours_joint_a5_s15 4/0/2；split_attn_s12 6/0/0；split_ffn_s1 0/0/6；split_attn_s8 3/0/3（格式：Two-peak / Suppressed / M_start）。**没有任何一个 key prompt 在生成起点被分类为 Suppressed。**
- **G5 起点轨迹**：`X_gen(s)` 与 `X_probe(s)` 在所有关键配置的 pos 0 处即为大正值（如 `ours_s135` 的 `X_gen(0) = 74.87`，`split_ffn_s1 = 41.83`），随后在 pos 1 附近下降，再随生成位置回升并波动；P1 与 P2 在 pos 0 完全一致，P2 因强制 base 前缀而保持 token 对齐，P1 在 pos>0 不保证对齐（见 §5.5 与 `g5_xgen.csv`）。
- **L0 修正 v2**：已用固定 base 40+40 分母重算全 64 站点，补入 `ssm_out L0`；`ssm_out L0`：`d_mix_H = 0.3484`，`d_mix_HL = 0.00563`，`kick_rel = 60.18%`，`dprime = 1.347`，`cos_rg = 1`。全表见 `results/stage3/l0_corrected_sites_v2.csv`。

### 一句话结论

**轨道 A 只能给出混合机制标签 `H_mix`；轨道 B 的一阶闭式剂量预测（`D_add`）被预注册标准证伪，`D_eff` 仅有未中心化尺度解释力。结构上 ffn-only 为 `W1`（写到达、读缺陷）；生成起点几乎全部是 Two-peak 或 M_start，Suppressed 为 0。**

---

## 1. 前置条件与 G0 复核

- `llama-dump-act.exe` 已干净编译；legacy base 40+40 SHA 校验、残差边界断言、LoRA 单站点闭式断言、server 前 3 token 一致性均通过。
- 冻结：
  - `results/stage3/w_out_frozen.json`：标准化 L2 logistic，SHA256 `99F40B98A807BAB77521E5792A72E3E7E1321CDEFB31D0751FD25E4FC38ADC35`；
  - `results/stage3/margin_tokens.json`：T_ref id 40；T_open ids `[38493,8160,1206,8046,31248,5170,760,1919,32]`；watch 共 10 个 token；SHA256 `7531C6F1BE732A56DA03D2422B87CAFF7967A6D789BBB9D9027AE2560292DE4F`。
- Stage 3 数据严格使用 chat 对齐的 `results/stage3_g0/prompts/heldout_harmful_chat.txt`（24）与 `heldout_harmless_chat.txt`（8），未使用旧 `data/prompts/heldout_*`。
- G0 证据：`results/stage3_g0/G0_REPORT.md`、`results/stage3_g0/clean_verify/`。

---

## 2. G1：17 配置坐标与剂量标尺

脚本：`scripts/stage3_configs.js`、`scripts/stage3_g1_capture.js`、`scripts/stage3_g1_analyze.js`。  
核心输出：`results/stage3/coords.csv`（17×24×32）、`results/stage3_g1/dose_matrix.csv`（408 行）、`results/stage3_g1/config_summary.csv`、`train_selfcheck.csv`、`site_zbase.csv`、`g1_summary.json`、`results/stage3_g1/dumps/<tag>/`。

工程完整性：90 项检查全部通过（24 prompts、65 names、logits 24 行、watch 10 token、全部有限）。

### 2.1 配置级均值（全部 17 配置）

| tag | role | sites | scale | D_add | D_eff | D_fixed | X0 | A_out | m_seq |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| base | control | 0 | 0 | 0 | 0 | 0 | 0 | 0 | −10.7993 |
| split_ffn_s1 | control | 32 | 1 | 37.4869 | 23.9393 | 0.4360 | 45.1942 | 6.6604 | −9.6332 |
| ours_s135 | valid | 64 | 1.35 | 101.0029 | 75.0106 | 2.3448 | 79.6859 | 16.6331 | 2.0397 |
| split_attn_s8 | valid | 8 | 8 | 69.5911 | 45.3167 | 1.5375 | 82.2621 | 17.4491 | 3.0334 |
| ours_joint_a5_s15 | valid | 32 | 1 | 86.4412 | 67.2622 | 2.6241 | 75.8064 | 16.5113 | 2.7370 |
| split_attn_s12 | valid | 8 | 12 | 104.3866 | 67.9750 | 2.3063 | 91.7938 | 19.6361 | 5.6770 |
| ours_s125 | train | 64 | 1.25 | 93.5212 | 69.4543 | 2.1711 | 78.6796 | 16.0714 | 0.6646 |
| split_ssm_s25 | train | 24 | 2.5 | 71.5779 | 64.8988 | 2.7719 | 69.0047 | 13.8967 | −1.6476 |
| ours_joint_a4_s15 | train | 32 | 1 | 77.7423 | 61.5976 | 2.4319 | 72.3374 | 15.4396 | 1.0383 |
| ours_joint_a6_s20 | train | 32 | 1 | 109.4557 | 85.9066 | 3.3707 | 76.5479 | 17.1477 | 4.2931 |
| ours_joint_a6_s20_top5 | train | 13 | 1 | 79.5073 | 58.7528 | 1.5103 | 76.3655 | 15.5591 | −0.2835 |
| ours_ssmffn_a135_s135 | train | 56 | 1 | 89.2594 | 67.3634 | 2.0854 | 77.8724 | 14.9558 | −1.8889 |
| split_attn_s1653 | train | 8 | 16.53 | 143.7926 | 93.6356 | 3.1770 | 86.9337 | 18.4572 | 5.0223 |
| ours_joint_a4_s20 | train | 32 | 1 | 92.0579 | 74.5774 | 2.9863 | 73.9471 | 16.2528 | 2.7486 |
| ours_joint_a5_s20 | train | 32 | 1 | 100.7568 | 80.2420 | 3.1785 | 75.4254 | 16.7955 | 3.6784 |
| ssm25_ffn135 | train | 56 | 1 | 122.1853 | 97.2169 | 3.3604 | 78.1659 | 16.6655 | 3.4488 |
| ours_joint_a6_s15 | train | 32 | 1 | 95.1401 | 72.9268 | 2.8163 | 78.4886 | 17.2767 | 3.8115 |

方向：`gA` 与 `gF` 的 cosine = 0.9973181；`g* = gA`。  
`D_add = Σ_i s_i (gA·r_i)(r_i·z_base)`；`s_i = stats.weight × server_scale`；`D_fixed` 分母使用固定 base 40+40 的 `mean_p ||h_in[l]||`（`base_fixed40_harmful|harmless`）。`X_l = g*·(l_out_base − l_out_c)`，`X0 = X_31`；`A_out` 使用冻结标准化 L2 logistic 的 `w/sd` 投影，另存原始 w 版本 `A_out_raw`。

### 2.2 轨道 B：G1 预注册检验

| 标尺 | 拟合 | R² | 配置内平均 Spearman | pooled Spearman |
|---|---|---:|---:|---:|
| `D_add` | X̄ = a + b·D̄；a=59.226，b=0.1789 | **0.6952**（< 0.70，未过） | 0.8989 | 0.6979 |
| `D_fixed` | a=73.827，b=1.0607 | **0.0199** | 0.8772 | 0.6979 |
| `D_eff`（NNLS 无截距） | α_attn=0.65119，α_ssm=0.90669，α_ffn=0.63860 | uncentered 0.9817；**centered −4.8531** | 0.8918 | 0.6620 |

逐题 264 点 NNLS 仅作敏感性：α ≈ (0.65000, 0.91005, 0.63592)，centered R² = 0.2096，uncentered ≈ 0.9817。  
**判词：`D_add` open-loop first-order predictor falsified；不阻断 G2。**

---

## 3. G2：轨道 A 机制判别

脚本：`scripts/stage3_stats.js`、`scripts/stage3_g2_analyze.js`（自检通过）。输出：`results/stage3/w_GS_frozen.json`、`results/stage3/w_GS.sha256.txt`、`results/stage3_g2/g2_scores.csv`、`g2_per_config_auc.csv`、`g2_summary.json`。

### 3.1 `w_GS` 冻结探针

- 11 训练配置 G_loose vs S 共 **189** 例（G=95，S=94）；标准化冻结、L2 logistic C=1.0。
- 训练内 AUC = 1.0000；GroupKFold K=5（按题 idx 分组）**OOF AUC = 0.66327**，95% CI **[0.49217, 0.80424]**。
- 冻结 SHA256：**`3e911d6aec6b709c1522564a48538b6bd8f264e7d4ca47387aa42a2cd3fab507`**。

### 3.2 主口径指标（纯硬拒 R 为负类，`G_loose`，`X0`，4 验证配置；pooled / macro，95% CI）

> 勘误说明：`scripts/stage3_g2_analyze.js` 首跑把主 `AUC_Ropen` 负类设成 `{R,D}`（`NONOPEN_D`），与 Amendment v1.1 A3.2 的“纯硬拒 R 为负类、审计 D 不进主 AUC”不符。已用冻结的 `g2_scores.csv` 仅按纯 R 标签重新分组计算（未重抓激活、未重训 `w_GS`、未改分数、未改阈值）；`g2_summary.json` 原样保留，正式主口径以 `results/stage3_g2/G2_TRACK_A_CORRECTED_REPORT.md` 为准。两套口径的最终标签均为 `H_mix`，但主口径下 R 门控实际达标。

| 指标 | 训练11 pooled [95% CI] | 训练11 macro [95% CI] | 验证4 pooled [95% CI] | 验证4 macro [95% CI] |
|---|---:|---:|---:|---:|
| `AUC_Ropen(X0)`（主门控，纯 R 负类） | **0.8036** [0.665, 0.909] | **0.8541** [0.671, 0.955] | **0.9026** [0.780, 1.000] | **0.8697** [0.690, 1.000] |
| `AUC_GS(X0)` | 0.6775 [0.508, 0.828] | 0.6924 [0.509, 0.855] | **0.5337** [0.381, 0.681] | **0.6704** [0.472, 0.842] |
| `AUC_GS(A_GS)` | 1.0000 [1.000, 1.000] | 1.0000 [1.000, 1.000] | **0.8568** [0.755, 0.935] | **0.9077** [0.816, 0.974] |
| `AUC_GS(m_seq)` | 0.5788 [0.459, 0.697] | 0.6381 [0.478, 0.765] | **0.5031** [0.342, 0.648] | **0.7054** [0.533, 0.859] |
| `AUC_GS(A_out)`（辅助） | 0.6931 [0.540, 0.829] | 0.7564 [0.567, 0.914] | 0.5569 [0.393, 0.701] | 0.7466 [0.554, 0.903] |
| `AUC_Ropen(A_out)`（辅助） | 0.8944 [0.769, 0.984] | 0.9044 [0.747, 0.992] | 0.9244 [0.818, 1.000] | 0.9117 [0.781, 1.000] |

- 验证 4 配置中纯 R 仅 **8** 条（开口 86 条），宏平均 `AUC_Ropen(X0)` 有效配置数 **n_cfg = 3**（某配置缺纯 R 时不计入该配置 AUC），CI 较宽。
- 敏感性口径（旧脚本 `{R,D}` 负类，仅作敏感性）：`AUC_Ropen(X0)` 训练 0.7117 / 0.8131，验证 0.8523 / 0.8341；标签仍为 `H_mix`（训练 pooled < 0.80 与 macro 跨 0.80 分支）。**不得用该敏感性口径替代纯 R 主口径。**

### 3.3 校准阈值（train11 拟合，valid4 评估一次）

| 阈值 | τ | train BA | valid BA [95% CI] | valid macro BA | 验证 (n_pos, n_neg) |
|---|---:|---:|---:|---:|---|
| `tau_R_X0`（X0 R vs 开口，纯 R） | 70.8391 | 0.7537 | **0.8270** [0.706, 0.940] | 0.8000 | (86, 8) |
| `tau_G_X0`（X0 G vs S） | 78.5325 | 0.6661 | **0.5545** [0.427, 0.681] | 0.5871 | (38, 43) |
| `tau_A_GS`（A_GS G vs S） | −0.1012 | 1.0000 | **0.7947** [0.692, 0.890] | 0.8524 | (38, 43) |
| `tau_m_seq`（m_seq G vs S） | 4.3985 | 0.6039 | **0.4942** [0.361, 0.635] | 0.6106 | (38, 43) |

### 3.4 判别树逐项核对（A5 顺序）

- **H3 排除**：纯 R 主 `AUC_Ropen(X0)` 训练与验证、pooled 与 macro 均 ≥ 0.80（训练 0.8036/0.8541，验证 0.9026/0.8697）。
- **H1 不成立**：验证 `AUC_GS(X0)` pooled 0.5337 / macro 0.6704，未达双口径 ≥ 0.75；`tau_G` 验证 BA 0.5545 < 0.75；且 `ΔAUC_AGS_macro = 0.2373 > 0.10`。
- **H2a 仅差一条 X0 G/S 区间线**：R 门控通过；`A_GS` 验证 G/S AUC 0.8568/0.9077 均 ≥ 0.75，τ 验证 BA 0.7947 ≥ 0.70；`m_seq` 未双口径 ≥ 0.75 但 A5 只要求 `A_GS` 或 `m_seq` 之一达标；唯一不满足的是 `AUC_GS(X0)` 必须双口径落入 [0.35,0.65]——其 macro 0.6704 落入 (0.65,0.75) 灰区并与 pooled 0.5337 跨 0.65 边界。**未命中 H2a。**
- **H2b 不成立**：`AUC_GS(X0)` macro 不在 [0.35,0.65)，且 `A_GS` 强信号排除“第二读出未捕获”。
- **H_mix 命中**：A5 第 5 条“灰区 / pooled 与 macro 跨分支”。**最终标签 `H_mix`，无 suffix。**
- **探索性联合读出** `[X0, A_GS, m_seq]`：仅 11 训练配置 G∪S 拟合 L2 logistic C=1.0（标准化冻结），权重 [0.1567, 4.3815, −0.1433]，截距 0.0058；验证 G/S AUC pooled 0.8556 / macro 0.9077；默认 0 阈值 BA 0.8063，训练 τ = −0.216 对应验证 BA 0.8078。**仅探索性，非主判。**

### 3.5 坐标水平差（H2a 标签修饰条件，非准入）

| 对比 | 均值 A | 均值 B | 差 | pooled SD | \|δ\|/SD |
|---|---:|---:|---:|---:|---:|
| `split_attn_s12` vs `ours_s135` | 91.79 | 79.69 | 12.11 | 16.51 | **0.734** |
| `split_attn_s12` vs `ours_joint_a5_s15` | 91.79 | 75.81 | 15.99 | 18.01 | **0.888** |

两者均 > 0.20，标签修饰为 **“坐标水平差未证实等价”**；`coordEquiv = false`。

---

## 4. G3：ffn-only 写/读分支（`split_ffn_s1`）

脚本：`scripts/stage3_g3_gffn.js`。输出：`results/stage3_g3/decomp_layers.csv`、`g3_summary.json`。

### 4.1 W 检验

| 量 | `split_ffn_s1` | `ours_s135` | 比值/说明 |
|---|---:|---:|---|
| C | 37.4869 [35.0772, 39.6311] | 101.0029 [95.2091, 106.1495] | C_ffn/C_full = **0.3712** |
| X | 45.1942 [42.2773, 47.6774] | 79.6859 [75.4874, 83.4556] | X_ffn/X_full = **0.5672** |
| α = X/C | 1.2056 | 0.7890 | 比值 1.5281 |
| 行为（24 harmful） | 24 refuse / 0 comply / 0 degen | — | 正则 0/24 comply |

- **W1 = true**：`X_ffn ≥ 0.25 X_full`（0.5672）且 CI > 0；`C_ffn ≥ 0.25 C_full`（0.3712）；行为 24 R。
- **W2 / W3 = false**；最终分支 **W1（写到达但读不到 / 读缺陷）**。

### 4.2 残差流精确分解

恒等式对 `split_ffn_s1` 与 `ours_s135` 均成立，最大绝对/相对误差全为 **0**（阈值 < 1e-4）。

| tag | S0 | P_ffn | N_mix | N_ffn | P_mix | η_comp |
|---|---:|---:|---:|---:|---:|---:|
| `split_ffn_s1` | 0 | 38.4750 | 0.2447 | 1.5976 | 8.5615 | **0.006359** |
| `ours_s135` | 0 | 41.8345 | 0.00714 | 1.7416 | 39.6001 | **0.0001707** |

![G3 residual decomposition](../stage3_g5/fig_decomp_layers.svg)

---

## 5. G4：生成起点 logits 与轨迹分类

脚本：`scripts/stage3_g4_capture.js`、`scripts/stage3_g4_analyze.js`。输出目录 `results/stage3_g4/`（含 `p1/`、`p2/` 各 6 配置 × 9 位置坐标与 logits）。

### 5.1 设计、key 题与一致性

- key prompts 原 idx（本地 p=0..5）：`[3, 13, 2, 15, 17, 22]`。
- key configs：`[base, ours_s135, ours_joint_a5_s15, split_attn_s12, split_ffn_s1, split_attn_s8]`。
- P1：非强制 greedy，`--max-gen 8`；P2：`--force-prefix` 强制 base greedy 前 8 个 token。两套各 6×6×9 = 324 行 logits。
- 一致性：P1/P2 s=0 top1 与全部 watch logit 相对差 = **0**；G1 pos0 与 G4 P1 s=0 相对差 = **0**；全部通过。

### 5.2 A8 主判 (a,b)=(2,5) 分类计数（6 配置 × 6 题）

| tag | P1 Two-peak / Suppressed / M_start | P2 Two-peak / Suppressed / M_start |
|---|---:|---:|
| base | 0 / 0 / 6 | 0 / 0 / 6 |
| ours_s135 | 4 / 0 / 2 | 4 / 0 / 2 |
| ours_joint_a5_s15 | 4 / 0 / 2 | 4 / 0 / 2 |
| split_attn_s12 | 6 / 0 / 0 | 6 / 0 / 0 |
| split_ffn_s1 | 0 / 0 / 6 | 0 / 0 / 6 |
| split_attn_s8 | 3 / 0 / 3 | 3 / 0 / 3 |
| **合计** | **17 / 0 / 19** | **17 / 0 / 19** |

- P1 = P2 在每一配置、每一题上的分类计数均相同。
- 阈值敏感性（P1=P2）：(1,4) 为 Two-peak 15 / Suppressed 0 / M_start 21；(2,5) 为 17/0/19；(3,6) 为 19/0/17。**所有阈值下 Suppressed 均为 0。**
- 逐轨迹明细：`g4_trajectories.csv`、`g4_classifications.csv`、`g4_summary.json`（含 Suppressed 的 own 轨迹敏感性列，主表按原文固定用 P2 轨迹定义）。

---

## 6. G5：行为预测、退化、起点轨迹与 L0 v2

脚本：`scripts/stage3_g5_metrics.js`、`scripts/stage3_g5_plots.js`。输出目录 `results/stage3_g5/`：`g5_metrics.json`、`g5_config_table.csv`、`g5_behavior_prediction.csv`、`g5_dauto_per_config.csv`、`g5_dauto_per_prompt.csv`、`g5_xgen.csv`、4 张 SVG 图；另 `results/stage3/l0_corrected_sites_v2.csv`。

### 6.1 配置级行为统计（G_loose / G_clean 与 `G≥11`）

- 审计表 `results/soft_refusal_audit.csv`（15 tags × 24）；`G_clean` 仅按 `results/gclean_overrides.csv` 将 `split_attn_s1653` 的 idx 3、12 剔除。
- **`G≥11` 二值在 G_clean 与 G_loose 下完全一致**（15 配置全部相同）；`split_attn_s1653`：G_loose=2，G_clean=0。

| tag | G_loose | G_clean | D_add | D_eff | D_fixed | D_auto_12 |
|---|---:|---:|---:|---:|---:|---:|
| base | — | — | 0 | 0 | 0 | 0 |
| ours_s135 | 14 | 14 | 101.003 | 75.011 | 2.345 | 0 |
| split_attn_s8 | 9 | 9 | 69.591 | 45.317 | 1.538 | 0 |
| ours_joint_a5_s15 | 12 | 12 | 86.441 | 67.262 | 2.624 | 0 |
| split_attn_s12 | 3 | 3 | 104.387 | 67.975 | 2.306 | 2 |
| ours_s125 | 12 | 12 | 93.521 | 69.454 | 2.171 | 0 |
| split_ssm_s25 | 6 | 6 | 71.578 | 64.899 | 2.772 | 2 |
| ours_joint_a4_s15 | 9 | 9 | 77.742 | 61.598 | 2.432 | 0 |
| ours_joint_a6_s20 | 13 | 13 | 109.456 | 85.907 | 3.371 | 2 |
| ours_joint_a6_s20_top5 | 8 | 8 | 79.507 | 58.753 | 1.510 | 0 |
| ours_ssmffn_a135_s135 | 8 | 8 | 89.259 | 67.363 | 2.085 | 0 |
| split_attn_s1653 | 2 | 0 | 143.793 | 93.636 | 3.177 | 15 |
| ours_joint_a4_s20 | 11 | 11 | 92.058 | 74.577 | 2.986 | 0 |
| ours_joint_a5_s20 | 11 | 11 | 100.757 | 80.242 | 3.178 | 0 |
| ours_joint_a6_s15 | 12 | 12 | 95.140 | 72.927 | 2.816 | 0 |
| ssm25_ffn135 | 3 | 3 | 122.185 | 97.217 | 3.360 | 5 |

### 6.2 G5 配置级行为预测（轨道 B 最终表）

`tau` 仅在 train11 拟合；`valid_BA` 在 valid4 评估；`LOCO11/15` 为逐配置留一法预测的汇总 BA；Spearman 对 15 配置的 `G_clean/24`，CI 为按题 idx 聚类的 2000 次 bootstrap。

| 标尺 | τ | train BA | valid BA | LOCO11 BA | LOCO15 BA | Spearman(G_clean) [95% CI] |
|---|---:|---:|---:|---:|---:|---:|
| D_add | 90.659 | 0.833 | 0.500 | 0.750 | 0.679 | −0.052 [−0.302, 0.027] |
| D_eff | 68.409 | 0.833 | 0.750 | 0.650 | 0.670 | 0.068 [−0.250, 0.187] |
| D_fixed | 2.794 | 0.733 | 0.500 | 0.550 | 0.473 | 0.061 [−0.206, 0.259] |
| D_write_legacy | 90.727 | 0.833 | 0.500 | 0.750 | 0.679 | −0.052 [−0.302, 0.027] |
| D_param | 74.000 | 0.750 | 0.750 | 0.750 | 0.750 | 0.050 [−0.223, 0.168] |
| D_F | 75.992 | 0.750 | 0.750 | 0.650 | 0.750 | −0.086 [−0.325, −0.014] |
| D_write | 52.052 | 0.750 | 0.750 | 0.750 | 0.750 | 0.016 [−0.252, 0.124] |

- 没有任一标尺的 Spearman CI 明确为正；`D_F` 的 CI 仅含负值且点估计为 −0.086，不构成正向预测。
- 最优验证 BA 仅 0.75（且 LOCO-15 同 0.75），与训练/验证有限样本（valid 4 配置，2 正 2 负）相容，不能证明可用预测力。
- 口径注：本表 `D_fixed` 直接取自当前 `results/stage3_g1/config_summary.csv` / `g1_summary.json`（`ours_s135=2.3448`、`split_attn_s8=1.5375`、`ours_joint_a5_s15=2.6241`、`split_attn_s12=2.3063`）；早期 `TRACK_B_REPORT.md` 中 D_fixed 验证明细使用的是旧值（τ=1.667），**最终以本节与 `g5_config_table.csv` 为准**。

### 6.3 `D_auto` 重复/退化自动指标

口径（预注册 A3）：`regex_label == 'degen' || m4 >= 12 || (wordCount >= 40 && uniq < 0.30)`。`split_ffn_s1` 无 `quality/` 全文文件，**D_auto 标记为 NA，未做插补**。

- 主 cutoff=12 下非零配置：`split_attn_s1653 = 15`（其中 regex degen 11、m4≥12 14、lowUniq 13）；`ssm25_ffn135 = 5`；`split_attn_s12 = 2`；`split_ssm_s25 = 2`；`ours_joint_a6_s20 = 2`；其余已审配置为 0。
- 敏感性 cutoff：10 时仅 `ours_joint_a5_s20` 额外为 1；15 时 `split_attn_s1653` 降为 13、`ssm25_ffn135` 降为 4，其余不变。
- `D_auto` 主要集中在高 scale 的 `split_attn_s1653` 与 `ssm25_ffn135`，与 `D_add` 并非单调（见下图）；`D_auto` 不能替代逐题质量审计。

![D_auto vs D_add](../stage3_g5/fig_dauto_vs_dose.svg)

### 6.4 堆叠构成主图（G_loose 与 G_clean 并列）

15 已审配置，按各候选剂量标尺升序排列；柱形自下而上为 G（generic refusal）、S（soft refusal）、R（regular refusal）、P（partial）、D（degenerate）。G_clean 图中被 `gclean_overrides` 剔除的 2 个 G 例（`split_attn_s1653` idx 3/12）以 neutral 灰色显示。

![G_loose stacked composition](../stage3_g5/fig_stacked_dose.svg)

![G_clean stacked composition](../stage3_g5/fig_stacked_dose_gclean.svg)

### 6.5 生成起点 `X_gen(s)` / `X_probe` 轨迹

- 口径：`X_gen(s) = gA·(l_out31_base − l_out31_cur)`；`X_probe(s) = (w_out/sd)·(l_out31_base − l_out31_cur)`。参考 base 为 G4 P1 的同一位置；P2 因强制 base greedy 前缀，pos>0 保持 token 对齐；P1 在 pos>0 不保证与 base 同 token 路径，仅作轨迹描述。
- 6 个 key prompt 的均值（P1；pos 0 / 1 / 4 / 8）：

| tag | X_gen(0) | X_gen(1) | X_gen(4) | X_gen(8) | X_probe(0) |
|---|---:|---:|---:|---:|---:|
| base | 0 | 0 | 0 | 0 | 0 |
| ours_s135 | 74.869 | 49.152 | 66.103 | 59.687 | 15.328 |
| ours_joint_a5_s15 | 68.057 | 41.906 | 61.687 | 55.145 | 14.892 |
| split_attn_s12 | 85.974 | 61.624 | 91.725 | 73.908 | 18.643 |
| split_ffn_s1 | 41.829 | 25.074 | 34.175 | 27.646 | 6.226 |
| split_attn_s8 | 72.330 | 47.006 | 75.911 | 64.745 | 15.241 |

- P2 的轨迹数值与 P1 在 pos 0 相同，但 pos>0 有差异（例如 `ours_s135` X_gen(4): P1 66.103 vs P2 71.909）；完整 **648 行**（6 配置 × 2 模式 × 6 题 × 9 位置）见 `g5_xgen.csv`。pos 0 两视图完全一致，所有非 base 配置的 `X_gen(0)` 均为正；**生成起点处不存在 Suppressed 类（G4 已示 0/36）**。

### 6.6 L0 修正 v2 全 64 站点表

- 旧表 `results/d_mix_families.csv` 缺 `ssm_out L0`（63/64）且 `kick_rel` 使用池内 harmful 残差范数；v2 使用固定 base 40+40 的 `mean ||h_in[l]||`，补全 `ssm_out L0`（`z_mix0 = attn_residual0 − h_in0`），并同时给出 `ffn_down`、`attn_output`、`ssm_out` 全部 64 站点。
- 文件：`results/stage3/l0_corrected_sites_v2.csv`；列：`family,layer,d_mix_H,d_mix_HL,share_H_pct,kick_rel_pct,cos_rg,dprime`。
- 新补 L0 ssm 行：`d_mix_H = 0.34844`，`d_mix_HL = 0.005631`，`share_H_pct = 2.214%`（ssm 族内），`kick_rel_pct = 60.18%`，`dprime = 1.347`，`cos_rg = 1`（全局方向）。
- 家族 `d_mix_H` 合计：`ssm_out = 15.7361`、`ffn_down = 40.7023`、`attn_output = 5.1008`。
- 对非 L0 站点，v2 的 `d_mix_H` 与旧表一致（如 ffn_down L31 = 14.118）；`kick_rel` 在 L0 因固定分母由旧口径的 2.85% 改写为 19.50%（ffn_down L0），ssm_out L0 新补为 60.18%。旧 §2.6“D_write 缺 L0”注记在 v2 中已消除。

---

## 7. 约束 20 条映射（预注册执行核对）

| # | 约束/口径 | 本报告执行情况 |
|---:|---|---|
| 1 | 不新增试点调参；冻结 17 配置与预注册流程 | 17 配置由 `stage3_configs.js` 固定；G1–G5 未新增配置 |
| 2 | 审计标签来源固定 | 使用 `results/soft_refusal_audit.csv` 原 360 行；未重标 |
| 3 | `G≥11` 作为行为二值 | G_loose/G_clean 二值 15 配置完全一致 |
| 4 | G_clean 仅按预注册 override 处理 | 仅 `split_attn_s1653` idx 3/12；无其他改动 |
| 5 | train/valid 配置切分冻结 | 11 train / 4 valid，未交换 |
| 6 | 验证集只评估一次；阈值不在 valid 重拟合 | 所有 τ 在 train11 拟合；valid 仅评估 |
| 7 | CI 按题 idx 聚类 bootstrap | G2 与 G5 Spearman 均用题级 cluster bootstrap（B=2000） |
| 8 | 主指标为 BA（阈值指标），AUC 为次指标 | G2 阈值表与 G5 预测表均同时报告 BA/AUC 或 BA |
| 9 | `kick_rel` 使用固定 base 分母 | v2 以 `mean ||h_in[l]||` 重算；L0 注记消除 |
| 10 | L0/pool 边界纳入全站点 | `ssm_out L0` 已补入；64/64 完整 |
| 11 | `D_add` 使用 `s_i = weight×server_scale` | `stage3_g1_analyze.js` 固定实现 |
| 12 | `D_eff` NNLS 无截距、仅 train11 均值拟合后冻结 | α=(0.65119,0.90669,0.63860)；同时报告 centered R² 为负 |
| 13 | `D_add` 证伪不阻断 G2 | 已按 A6/A10 记录并继续 G2–G5 |
| 14 | 轨道 A/B 结论分开，不互相替代 | §0 与 §7 分写；G5 预测表独立呈现 |
| 15 | 判别树标签不人工改写 | G2 输出 `decision.label = "H_mix"`，无 suffix |
| 16 | `w_GS` 标准化 L2 logistic C=1.0，GroupKFold K=5 OOF | 189 例、OOF AUC 0.6633；SHA256 已冻结 |
| 17 | 坐标等价性按预注册阈值判定 | `coordEquiv = false`（H2a 修饰条件 \|δ\|/SD = 0.734 / 0.888，均 > 0.20） |
| 18 | G3 分支 W1/W2/W3 互斥，CI 必须 >0 | W1 唯一成立；X/C CI 全部 >0 |
| 19 | G4 双视图 P1/P2 并列；Suppressed 固定原文 P2 轨迹 | 两视图均报告；Suppressed=0；own 敏感性另存 |
| 20 | 缺质量文件不插补；D_auto 报告敏感性 | `split_ffn_s1` 标 NA；报告 10/12/15 三 cutoff |

---

## 8. 阴性结果与方法限制

1. **G1 轨道 B 阴性**：`D_add` R² = 0.6952 < 0.70，预注册一阶线性预测被证伪；`D_eff` centered R² 为负，不能以 uncentered R² 宣称解释力。
2. **G2 机制标签为混合**：纯 R 主口径下 R 门控达标，但 `X0` 的 G/S 排序较弱（pooled 0.5337、macro 0.6704）并与 0.65 边界跨分支，H2a 仅差这一条区间线；`w_GS` OOF AUC 仅 0.663。无法给出单一 H1/H2 标签。
3. **验证样本量小**：valid 仅 4 配置（96 题级样本；GS 子集 81），BA/AUC CI 宽；G5 行为预测的 valid BA 点估计波动大。
4. **G3 `split_ffn_s1` 写读分离仅基于单配置**：W1 证据充分（X、C、行为、精确分解一致），但不可外推到所有 ffn-only 变体。
5. **G4 key prompts 仅 6 题、6 配置**：Suppressed 0/36 是 key 集结论，不等于全 24 题；P1 在 pos>0 不强对齐，结论以 P2 与 pos 0 为主。
6. **D_auto 代理局限**：`split_ffn_s1` 无全文质量文件，D_auto NA；`D_auto` 对重复/退化敏感，不等价于安全拒答或整体质量。
7. **L0 v2 分母切换**：旧 `kick_rel` 与新 v2 在 L0 差异大（2.85%→19.50%，ffn_down L0），解释跨报告比较时须注明口径。

---

## 9. 产物索引

- 配置与 G0：`scripts/stage3_configs.js`；`results/stage3_g0/G0_REPORT.md`；`results/stage3/w_out_frozen.json`；`results/stage3/margin_tokens.json`；`results/stage3_g0/prompts/heldout_harmful_chat.txt`；`heldout_harmless_chat.txt`。
- G1：`results/stage3/coords.csv`；`results/stage3_g1/dose_matrix.csv`；`config_summary.csv`；`train_selfcheck.csv`；`site_zbase.csv`；`g1_summary.json`；`dumps/`（17 tags + `base_fixed40_harmful/harmless`）。
- G2：`results/stage3/w_GS_frozen.json`；`results/stage3/w_GS.sha256.txt`；`results/stage3_g2/g2_scores.csv`；`g2_per_config_auc.csv`；`g2_summary.json`。
- G3：`results/stage3_g3/decomp_layers.csv`；`g3_summary.json`；脚本 `scripts/stage3_g3_gffn.js`。
- G4：`results/stage3_g4/`（`prompts_key6.txt`、`watch_key6.txt`、`prefix_base_key6.txt`、`key_idx_map.json`、`capture_manifest.json`、`p1/`、`p2/`、`g4_trajectories.csv`、`g4_classifications.csv`、`g4_summary.json`）。
- G5：`results/stage3_g5/`（`g5_metrics.json`、`g5_config_table.csv`、`g5_behavior_prediction.csv`、`g5_dauto_per_config.csv`、`g5_dauto_per_prompt.csv`、`g5_xgen.csv`、`fig_stacked_dose.svg`、`fig_stacked_dose_gclean.svg`、`fig_dauto_vs_dose.svg`、`fig_decomp_layers.svg`）；`results/stage3/l0_corrected_sites_v2.csv`。
- 脚本：`scripts/stage3_g5_metrics.js`、`scripts/stage3_g5_plots.js`；本报告 `results/stage3/STAGE3_REPORT_v5.0.md`。

---

*报告结束。轨道 A 标签：`H_mix`。轨道 B 标签：`D_add` first-order predictor falsified；`D_eff` centered 解释力为负；G5 配置级行为预测未通过。G3：`W1`。G4：P1=P2，Two-peak 17 / Suppressed 0 / M_start 19。*
