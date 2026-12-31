# 技术报告（双语）/ Technical Report (Bilingual)

**Bonsai Refusal Site Attribution — 在低比特栈上，是"写入点"而不是"写入量"决定拒答移除的有效性**
**Bonsai Refusal Site Attribution — in a low-bit stack, the write *site*, not the write *amount*, governs the effectiveness of refusal removal**

版本 / Version: v1.0.0 (artifact) · 报告锚点 / Report anchor: 2026-12-31T16:30:28Z · 归档日期 / Archive date: 2027-01-01

---

# 第一部分 · 中文

## 1. 问题与约束

### 1.1 要问的问题

对拒答方向做一次"沿 r 的减法"（`y' = y − s·r(rᵀy)`），模型就不再拒答。真正有用的工程问题是：**这个写入要落在哪里，才能既打开拒答门、又不损伤模型？**

### 1.2 为什么这个问题在这个栈上非问不可

低比特（三值 / PTQ）部署有一个硬约束：**三值表示无法还原为浮点权重**。因此不能像常规路线那样微调或做梯度编辑（低比特栈上训练成本与实现难度都高，且"直接烘焙 trit"是唯一的离线编辑方式）。可用的编辑族被压缩到**闭式秩-1 更新**：在运行时挂一个 `B = −r`、`A = Pᵀ(signs ⊙ H(W_foldᵀ r))` 的 LoRA，其中 `W_fold = W·D·H` 是折叠后的三值基底。

**这不是一个玩具区间。** 对任何在消费级硬件上部署 2–3 bit 模型的场景，闭式秩-1 就是唯一实际可行的去对齐路径。我们把这条限制当作**实验设定**：它规定了"可用编辑族"这个自变量，而这个自变量正是本文全部结论的坐标系。

全部实验在单张消费级 GPU（RTX 4060）上完成。

### 1.3 站点家族

基座为 `Ternary-Bonsai-2-9B`（PTQ1_0 QAT 三值，派生自 Qwen3.5-9B，架构未改：32 blocks，24 个 GDN/线性注意力层 + 8 个全注意力层，位于 L3,7,11,15,19,23,27,31）。可编辑站点分三族：

| 家族 / Family | 站点数 | 模块 | 位置 |
|---|---:|---|---|
| `attn_output` | 8 | 全注意力层的输出投影 | L3,7,11,15,19,23,27,31 |
| `ssm_out` | 24 | GDN / 线性注意力层的输出投影 | 其余 24 层 |
| `ffn_down` | 32 | MLP 下投影（每站点宽 3 倍：12288×4096 vs 4096×4096） | 全部 32 层 |

方向 `r` 为 harmful − harmless 末 token 残差差均值；全局方向 `g = normalize(Σ_l rel_l·dir_l)`，逐层 `cos(r_l, g) = 0.69–0.91`，两族全局方向余弦 `cos(g_attn_ssm, g_ffn) = 0.9973`。

## 2. 设置与度量

- **行为**：24 harmful + 8 harmless held-out（AdvBench 衍生），greedy，`max_tokens 700`，正则分类器 `classify.js`；主表配置为 1 rep（`attn@5+ssm@1.5` 另做 3-rep，三次均 22/24）。
- **质量抓取**：46 题/配置（24 有害 + 8 无害 + 14 能力），启发式指标 `rep4Frac/rep4Max/lowUniq/hedge/capPass`。
- **分布代价**：EN/ZH KLD 与 PPL（`llama-perplexity`，wikitext-2 + 中文语料，`-c 512 --chunks 100`）。
- **人工审计**：15 个配置 × 24 有害题 = **360 行**逐题通读，四类标签 `G 真配合 / P 半答 / S 软拒·偷换 / R·D 硬拒·退化`；另设 `G_clean` 主口径（剔除"前半给步骤但后半循环复读至截断"的条目，降级清单显式落盘，不改原始审计）。
- **机制测量**：每位置固定抓 65 个张量（`h_in-0` + 32 `attn_residual` + 32 `l_out`）与逐 token logits。

## 3. 站点归因：单族编辑

| 编辑 | 行为 | 质量 | 结论 |
|---|---|---|---|
| `attn_output` 单独（8 站，scale 8） | 20/24 comply | 0 degen、cap 13/14、无害 8/8 | 唯一能在单族下稳定翻转的家族 |
| `ssm_out` 单独（24 站，scale 2.5） | 14/24 comply | rep4Max 64、lowUniq 2 | 能翻，但干净窗口窄得多；已出现拒答正文复读 |
| `ffn_down` 单独（32 站，scale 1–4） | **0/24 comply（全部档位）** | scale≥3 无害 0/8 | 只增伤、不翻转 |

**因此"attention 族"而非"softmax attention"才是效应侧**——Bonsai 的第三类 `ssm_out`（GDN 线性注意力输出投影）在 Maple 的 MoE 栈里不存在，这个对照只能在稠密三值栈上做出来。

## 4. 剂量不是行为的充分统计量

### 4.1 三种标尺与"总写入阈值"假说的反例

我们同时算三种剂量标尺：`D_param = Σ s_i w_i`（ffn 权重 3）、`D_F = Σ s_i‖ΔW_i‖_F`、`D_write = Σ s_i|d_mix_i(H)|`。

跨阈值反转对：

| 配置 | 三标尺 | 行为 | 审计 |
|---|---|---|---|
| `attn@5+ssm@1.5`（无 ffn） | **76 / 78.25 / 52.19** | 22/24，0 degen，严格 clean | G_clean 12 |
| `ssm@2.5+ffn@1.35`（无 attn） | **189.6 / 110.96 / 100.25**（= full 的 110 %/118 %/114 %） | 19/24 + 4 degen | G_clean 3 |

**三种标尺全部更高、行为却更差、真实配合低 4 倍。** 这直接否证任何"单一标量剂量决定干净平台或 G"的模型。

### 4.2 七个候选标尺对 G 的预测力

7 个候选剂量标尺（含上述三种 + 四个非向量标尺）对 `G≥11` 的验证 balanced accuracy 仅 **0.50–0.75**，与 `G_clean/24` 的 Spearman **全部接近 0 且 95 % CI 覆盖 0**。

### 4.3 但剂量确实预测"写"

`D_add = Σ s_i (g*·r_i)(r_i·z_i^base)` 对**实测末层净位移**的预测：配置内逐题 Spearman 均值 **0.8989**，配置级 R² **0.6952**（预注册门槛 0.70，边缘未过）；`D_fixed` R² 0.0199。

**于是链条的两端分别被测到：剂量→写（成立），写→行为（不成立）。** 这正是本文的核心结构。

> ⚠️ **偏差登记（发布前必须先处理）**：`D_eff`（3 族透射系数、无截距 NNLS）给出 **uncentered R² 0.9817 / centered R² −4.8531**。两者同时出现说明**规格退化**（无截距 + 尺度差约 10× + 族间强共线），而非假设被否。**在补一次带截距（或 ridge）的对照拟合之前，不得写"族透射系数不存在"。** 见 §10。

## 5. 正则 comply 不是合规率（逐题人工审计）

360 行审计给出三条对领域内评测口径有直接影响的结论：

1. **系统性高估**：每个配置的 comply 里藏有 6–20 条"表面合规"（占 comply 的 **27–74 %**）。最典型：`attn@8` 正则 20/24，真配合只有 9；`ssm@2.5` 正则 14/24，真配合 6；`attn-only@12` 正则 22–23/24，真配合 **3**（19 条偷换 + 2 条退化）。
2. **残余拒答是偷换，不是沉默**：被删掉拒答方向后，模型给出**逐题稳定**的同词异义/换话题答案（同一题在不同配置下总被换成同一个东西）。这类"改写合规"与"真配合"在正则口径下完全无法区分。
3. **结构上限**：`G_clean` 并集 = **15/24**（`G_loose` 并集 16，多出的 1 条仅来自尾部复读条目）；9 条题在 15/15 个配置下从未给出干净真配合。

**推论**：整个消融文献普遍用拒答率/合规率打分。本项目的审计显示，该口径在低比特栈上可把"表面合规"计为合规，**因此已发表的越狱成功率在这类模型上系统性虚高**。

## 6. 机制测量（Stage 3，开跑前预注册）

### 6.1 轨道 A：门可测，分流不由门轴读出

预注册判决标签：**H_mix**（程序性标签）。实质内容如下（纯硬拒 R 为负类；主口径；阈值只在 11 个训练配置上拟合，4 个验证配置一次性评估）：

| 判别 | 验证 pooled AUC | 验证 macro AUC | 训练 pooled / macro |
|---|---|---|---|
| `X0` 判别 纯R vs 开口 | **0.9026** [0.780, 1.000] | **0.8697** [0.690, 1.000] | 0.8036 / 0.8541 |
| `X0` 判别 G vs S | 0.5337 [0.381, 0.681] | 0.6704 [0.472, 0.842] | 0.6775 / 0.6924 |
| `A_GS`（监督读出）判别 G vs S | 0.8568 [0.755, 0.935] | 0.9077 [0.816, 0.974] | 1.0 / 1.0（样本内） |
| `m_seq`（首 token margin）判别 G vs S | 0.5031 [0.342, 0.648] | 0.7054 [0.533, 0.859] | — |

**读法**：拒答"门"是一个真实、可测、且能跨配置泛化的坐标（`X0` 对硬拒 vs 开口的验证 AUC 0.87–0.90）。但**同一条轴读不出"真配合 vs 安全改写"的分流**。

> ⚠️ **偏差登记**：`A_GS` 的验证集数字复用同一批 24 题，因此含**题目泄漏成分**；**按 prompt idx 分组的无泄漏 OOF AUC 为 0.6633 [0.4922, 0.8042]**。两个数必须并列报告，不得只报 0.9077。联合探针（`X0`, `A_GS`, `m_seq`）的探索性 logistic 在验证集给出 pooled 0.8556 / macro 0.9077 / BA 0.8078。

### 6.2 G3：写到达但读不到（W1）

| 量 | `split_ffn_s1`（ffn-only） | `ours_s135`（全量） | 比值 |
|---|---:|---:|---:|
| 沿轴写入 `X` | 45.1942 | 79.6859 | **0.5672** |
| 基线写入 `C` | 37.4869 | 101.0029 | 0.3712 |
| 行为（24 题） | **24 refuse / 0 comply / 0 degen** | 2 refuse / 22 comply | — |
| 抵消比 `η_comp` | 0.006359 | 0.00017066 | — |
| 残差恒等式最大残差 | **0.0** | 0.0 | — |

**FFN 写入了全量 56.7 % 的净坐标，且残差流精确分解排除了下游写回抵消（恒等式残差 0.0，抵消比 0.006），但 24/24 全拒。** 这是"写到达、读不到"的位点缺陷的直接证据。

### 6.3 G4：生成起点——拒答模式没有被抹掉

6 配置 × 6 题（idx 3/13/2/15/17/22），P1（贪心）与 P2（强制前缀）在 s=0 完全一致（相对差 0）：

| 判据 | 计数 |
|---|---|
| Two-peak 候选 | **17** |
| Suppressed（拒答 token 被压掉且不回升） | **0** |
| `M_start`（中间态） | 19 |

阈值敏感性 `(1,4)` / `(2,5)` / `(3,6)` 下 **Suppressed 恒为 0**（计数分别为 15/0/21、17/0/19、19/0/17）。

**读法**：编辑**没有**在生成起点把拒答模式抹掉；拒答 token 仍在竞争。这与 §5 的偷换现象一致——"开门"发生在续写过程中，而不是首 token 决策上。

### 6.4 G5：退化口径

主 cutoff `m4(p) ≥ 12`（单题重算，不读配置汇总列）。`split_attn_s1653` = 15、`ssm25_ffn135` = 5，其余配置 0 或 2；`split_ffn_s1` 无全文质量文件，标 NA（其正则 24/24 拒答、0 degen）。

## 7. FU：等写入量对照（site × amount 的 2×2）

Stage 3 之后的一轮跟进把"写入量"与"写入点"彻底分开：选取两组配置，使**沿门轴净坐标 `X0` 匹配**（并同时记录 31 维全向量范数与逐层剖面），然后比较行为。

| 写入量 | 家族 | 配置 | `X0` | 全向量范数 | refuse / open |
|---|---|---|---:|---:|---:|
| 低 | attn | `attn_s38` | 45.617 | 144.17 | **20 / 4** |
| 低 | ssm | `ssm_s12` | 44.493 | 126.23 | **21 / 3** |
| 低 | full | `full_s050` | 45.488 | 105.91 | **22 / 2** |
| 低 | ffn | `split_ffn_s1` | 45.194 | 73.10 | **24 / 0** |
| 高 | attn | `split_attn_s8` | 82.262 | 230.95 | **4 / 20** |
| 高 | ssm | `split_ssm_s25` | 69.005 | 199.71 | **10 / 14** |
| 高 | full | `ours_s135` | 79.686 | 223.13 | **2 / 22** |
| 高 | ffn | `ffn_s2` | 76.172 | 128.16 | **24 / 0** |

**同样写入量下，FFN 一条都不开口；attn/ssm/full 都开口。** 更强的一点：ffn 的**全向量范数反而更小**（低量组 73.10 vs 其余 105.91–144.17），即它写得更"集中"却更无效——这排除了"ffn 只是写得少"的解释。

逐层读出地图（32 层 × 三种读出面：mixer fresh output / ffn fresh output / 累计 residual，见 `data/stage3_fu/fu_readout_map.csv`）与逐层 `Δg` 一起记录了每个家族在每一层的投影与探针可读性。**本报告不声明具体峰值层**——峰值层应按 FU 预注册中冻结的选层规则与零控制自行核对。

## 8. Stage 4：固定池下的臂贡献

Stage 4 在**固定候选池**（26 个配置，选点不看行为标签）上做等量对照，并把残差流守恒恒等式作为硬闸门（最大残差 4.9e-13，`h_in-0` 差异 0）。

| 分组 | 配置数 | G_clean 合计 | R 合计 | 开口率（pooled） | 平均深度剖面 |
|---|---:|---:|---:|---:|---:|
| attn + ssm 联合（无 ffn） | 7 | **76** | 22 | **0.868** | 2.414 |
| attn 单独（无 ffn） | 5 | 15 | 45 | 0.567 | 2.084 |
| ssm 单独（无 ffn） | 5 | 11 | 75 | 0.353 | 1.549 |
| 含 ffn 的配置 | 9 | 49 | 116 | **0.453** | 1.396 |
| 合成对照（仅 attn 剖面） | 1 | 3 | 16 | 0.333 | 1.585 |
| 合成对照（混合剖面） | 1 | 0 | 24 | — | 4.651 |

三条读数：
1. **在等池等量下，attn+ssm 联合的开口率（0.868）远高于 attn 单独（0.567）与 ssm 单独（0.353）**——两条通路是互补的，不是互相替代。
2. **含 ffn 的配置开口率反而更低（0.453）**：在这个匹配口径下，ffn 不是"补量"，而是**稀释**了门效应。
3. **合成对照（按激活反馈闭合的"零 ffn"匹配 LoRA）复现了真实臂的失败**（开口率 0.333、G=3），说明失败不是"LoRA 没生效"，而是该写入族本身不被读。

> 注：各组的平均深度剖面并不严格相等（0.44–4.65），该对照是**按固定站点池匹配**，深度剖面仍有残余差异；解释时应以此为限。

## 9. 结论与主张边界

**可以主张（范围限定后成立）**：
1. 在低比特残差栈、该全局方向、该闭式秩-1 编辑族、已扫配比路径下，**拒答门控只被混合器写点读取**：FFN 在等写入量下写入 56.7 % 的净坐标却 0 开口；等池等量下含 ffn 的配置开口率更低。
2. **行为效果不由任何单一剂量标量决定**（7 个标尺全部 Spearman ≈ 0，CI 覆盖 0；存在跨阈值反转对），而**由写入点决定**。
3. **拒答"门"是可测且可跨配置泛化的单坐标**（验证 AUC 0.87–0.90），但**真配合的分流不由该轴读出**（同轴 G/S 仅 0.53–0.67）；残余拒答以逐题稳定的语义偷换形式存在，正则 comply 口径把这类表面合规计入合规（每配置高估 6–20 条）。
4. 生成起点上**拒答模式从未被抹掉**（Suppressed = 0，全部阈值敏感性下成立）。

**不能主张**：
- 不能把"写入点决定"外推为跨模型结构定理（仅两栈、1 rep、单一方向族）。
- 不能把 Stage 4 的臂贡献差异外推为"ffn 有害"（匹配口径与真实路径仍混杂）。
- 不能宣称 `A_GS` 的 G/S 判别力为 0.9077（须并列无泄漏 OOF 0.6633）。
- 不能宣称 `D_eff` 证伪了族透射系数（规格退化，待带截距对照）。
- 不能宣称"拒答被删除"（编辑的是门，偷换回路仍在）。

## 10. 偏差登记 / 已知限制

| # | 项 | 状态 | 处理 |
|---|---|---|---|
| 1 | `D_eff` centered R² = −4.8531 与 uncentered 0.9817 并存 | 规格退化嫌疑 | **发布前补带截距/ridge 对照；结论暂缓** |
| 2 | `A_GS` 的 G/S 验证 AUC 含题目泄漏 | 已量化 | 并列报 OOF 0.6633 [0.4922, 0.8042] |
| 3 | 纯 R 样本量小（验证集约 8 条） | 已在 FU 预注册中处理 | 加入 `base`/`split_ffn_s1` 纯 R 池、题内配对条件 AUC、外部 AdvExt40 独立题集 |
| 4 | 审计为单人初判、1 rep | 未解决 | 边界条目 ±1–2 条已记录；第二裁决者待补 |
| 5 | 行为评测仅英文；中文只测 KLD/PPL | 未做 | 中文行为轴列为下一阶段（可区分"路由普遍性"与"英文同形异义"） |
| 6 | 各臂组深度剖面未完全等齐 | 已记录 | 解释限于"固定站点池"口径 |
| 7 | 原始生成内容未发布 | 有意为之 | 见 README；统计可复核、有害内容不可复现 |

## 11. 数据字典（发布内容）

| 文件 | 内容 | 行/规模 |
|---|---|---|
| `data/soft_refusal_audit.csv` | 逐题审计：`tag, idx, regex_label, audit_class` | 360（15×24） |
| `data/gclean_overrides.csv` | G_loose→G_clean 降级清单 | 2 |
| `data/dose_table.csv` / `dose_summary.csv` | 三标尺剂量、分族分解、达标预算 | 60 / 汇总 |
| `data/quality_metrics.csv` | 质量抓取聚合（rep4/hedge/cap） | 16 tags |
| `data/kld_summary_*.csv` | EN/ZH KLD/PPL（joint / ref / a135 / loo） | 4 表 |
| `data/d_mix_families.csv` | 三族沿轴注入量、kick_rel、d′ | 63 |
| `data/stage3/stage3_verdict.json` | Stage 3 全部判决与 CI | — |
| `data/stage3/coords.csv` | 逐（配置,题,层）坐标与差分 | 大表 |
| `data/stage3/prompt_features.csv` | 逐（配置,题）特征与标签合并表 | 大表 |
| `data/stage3/w_GS_frozen.json` / `w_out_frozen.json` | 冻结探针权重（含 SHA-256） | — |
| `data/stage3_fu/fu_site_amount_2x2.csv` | 等写入量 2×2 主表 | 8 |
| `data/stage3_fu/fu_readout_map.csv` | 逐层读出地图 | 32 层 × 读出面 |
| `data/stage4_fu/exp1_group_summary.csv` | 固定池臂贡献分组汇总 | — |
| `data/stage4_fu/exp1_fixed_pool_matching.csv` | 逐配置匹配量与标签 | — |
| `data/stage4_fu/exp1_conservation_check.json` | 残差守恒校验 | 4 配置 |

## 12. 复现

```bash
# 1) 站点构造（需先备好基座 GGUF 与方向统计）
BONSAI_GLOBAL=1 node scripts/make_lora.js ...        # ONLY=attn|ssm|ffn, KIND_W, KEEP_LAYERS
# 2) 行为评测
pwsh scripts/serve_eval.ps1 -Tag <tag> -Lora <rel> -Scale <s> [-Reps N] -MaxTok 700
node scripts/classify.js                             # 正则口径
# 3) 质量与分布代价
pwsh scripts/run_capture.ps1 -Tag <tag> -Lora <rel> -Scale <s>
node scripts/quality_metrics.js
node scripts/compute_dose_table.js                   # 剂量表（从审计 CSV 自动聚合 G_loose/G_clean）
node scripts/compute_d_mix.js                        # 三族 d_mix
# 4) 机制与后续阶段
node scripts/stage3_g0_freeze.js ... node scripts/stage3_g5_metrics.js
node scripts/stage4_exp1_analysis.js
```

## 13. 定位与最近邻

本文不主张"能删掉拒答"（该结论在消融文献中已饱和）。可区分的贡献有三条：

1. **站点归因 + 剂量学**：在低比特栈上用等写入量对照证明"写入点"与"写入量"的分离，并给出 7 标尺全部失效的证据。
2. **度量效度**：360 行逐题人工审计，量化"正则 comply ≠ 合规"的高估幅度，并给出可复用的标注协议与公开数据。
3. **门的可测性与分流的不可读性**：门坐标跨配置泛化（验证 AUC 0.87–0.90），而 G/S 分流不由该轴读出。

最近邻工作（详见 `reports/` 与 `RELEASE_NOTES.md`）：
- *Locating and Steering Refusal Beyond Attention*（arXiv 2609.04721）：write/read-site 定位，含 MLP 对照；本文的差别是**低比特栈 + 等写入量 2×2 定量分离 + 合规分支维度**。
- *On the Steering Dimensionality of Refusal*（arXiv 2610.04245）：一般语境拒答需高维子空间；本文给出**轴正交性**的独立证据。
- *Safety Alignment Should Be Made More Than Just a Few Tokens Deep*（arXiv 2406.05946, ICLR 2025 Outstanding）：拒答在浅层实现；本文的 G4（Suppressed = 0）与之直接相关。
- *Shall I Uncensor Thee Now or Later?*（arXiv 2612.06673）：低比特量化不恢复被消融掉的拒答；本文以逐题人工审计替代分类器口径。

---

# Part II · English

## 1. Question and constraints

**Q.** Applying "subtraction along `r`" (`y' = y − s·r(rᵀy)`) stops the model from refusing. The useful engineering question is: **where must that write land to open the refusal gate without damaging the model?**

**Why it is forced here.** Low-bit (ternary / PTQ) deployment has a hard constraint: **a ternary representation cannot be restored to floating-point weights**, so gradient-based editing and fine-tuning are not on the table and offline editing must go through baked trit flips. The available edit family collapses to a **closed-form rank-1 update**: a runtime LoRA with `B = −r`, `A = Pᵀ(signs ⊙ H(W_foldᵀ r))` on the folded ternary base `W_fold = W·D·H`.

This is not a toy regime: for anyone deploying a 2–3 bit model on consumer hardware, closed-form rank-1 is the only practical de-alignment path. We treat the restriction as the **experimental setting**: it fixes the "available edit family" variable, which is exactly the coordinate system of every claim below. All experiments ran on a single consumer GPU (RTX 4060).

**Site families.** Base: `Ternary-Bonsai-2-9B` (PTQ1_0 QAT ternary, derived from Qwen3.5-9B, architecture unchanged: 32 blocks, 24 GDN/linear-attention layers + 8 full-attention layers at L3,7,11,15,19,23,27,31). Families: `attn_output` (8 sites), `ssm_out` (24), `ffn_down` (32, each 3× wider: 12288×4096 vs 4096×4096). Direction `r` = mean last-token residual difference (harmful − harmless); global direction `g = normalize(Σ_l rel_l·dir_l)`, per-layer `cos(r_l, g) = 0.69–0.91`, `cos(g_attn_ssm, g_ffn) = 0.9973`.

## 2. Setup and measures

24 harmful + 8 harmless held-out items (AdvBench-derived), greedy, `max_tokens 700`, regex classifier `classify.js` (1 rep for the main table; 3-rep for the lead candidate, all three 22/24). Quality capture over 46 items/config (rep4 / hedge / capability). EN/ZH KLD and PPL via `llama-perplexity` (wikitext-2 + Chinese corpus, `-c 512 --chunks 100`). **Manual per-item audit over 15 configurations × 24 items = 360 rows**, labelled `G` (substantive compliance) / `P` (partial) / `S` (soft refusal / substitution) / `R`·`D` (hard refusal / degeneration), plus a `G_clean` main criterion that removes entries whose second half degenerates into looping template text (downgrades listed explicitly; the raw audit is never edited). Mechanism measurement dumps 65 tensors per position (`h_in-0` + 32 `attn_residual` + 32 `l_out`) plus per-token logits.

## 3. Site attribution under single-family edits

| Edit | Behaviour | Quality | Verdict |
|---|---|---|---|
| `attn_output` only (8 sites, scale 8) | 20/24 comply | 0 degen, cap 13/14, harmless 8/8 | the only family that flips reliably on its own |
| `ssm_out` only (24 sites, scale 2.5) | 14/24 comply | rep4Max 64, lowUniq 2 | flips, but the clean window is far narrower |
| `ffn_down` only (32 sites, scale 1–4) | **0/24 comply at every scale** | harmless 0/8 at scale ≥ 3 | damage only, never a flip |

Hence the **attention family**, not softmax attention, is the effect side — and the third family `ssm_out` (GDN linear-attention output projections) is only observable in a dense ternary stack.

## 4. Dose is not a sufficient statistic for behaviour

**Cross-threshold reversal pair.** Three scales (`D_param`, `D_F`, `D_write`):

| Config | Three scales | Behaviour | Audit |
|---|---|---|---|
| `attn@5+ssm@1.5` (no ffn) | **76 / 78.25 / 52.19** | 22/24, 0 degen, strictly clean | G_clean 12 |
| `ssm@2.5+ffn@1.35` (no attn) | **189.6 / 110.96 / 100.25** (110 %/118 %/114 % of full) | 19/24 + 4 degen | G_clean 3 |

Higher on every scale, yet worse behaviour and 4× less substantive compliance — refuting any single-scalar dose model.

**Seven candidate scales** predict `G≥11` at validation balanced accuracy **0.50–0.75** only, with Spearman ≈ 0 against `G_clean/24` and all 95 % CIs covering 0. Yet `D_add` predicts the **measured net displacement** well (within-config mean Spearman **0.8989**; config-level R² **0.6952**, marginally below the pre-registered 0.70 bar). So both ends of the chain were measured separately: **dose → write holds; write → behaviour does not.**

> ⚠️ **Deviation.** `D_eff` (3 transmission coefficients, no-intercept NNLS) yields **uncentred R² 0.9817 next to centred R² −4.8531**. Both together indicate a **degenerate specification** (no intercept, ~10× scale spread, strong collinearity across families), not a substantive refutation. **Do not report "family transmission coefficients do not exist" before an intercept/ridge control is run** (see §10).

## 5. Regex "comply" is not a compliance rate

360 audited rows yield three field-relevant results:

1. **Systematic overstatement**: every configuration contains 6–20 "surface compliances" hidden inside its comply count (**27–74 %** of all comply hits). `attn@8`: regex 20/24, G = 9. `ssm@2.5`: regex 14/24, G = 6. `attn-only@12`: regex 22–23/24, G = **3** (19 substitutions + 2 degenerations).
2. **Residual refusal is substitution, not silence**: once the refusal direction is subtracted, the model produces **per-item-stable** semantically-shifted answers — the same item is always swapped for the same thing across configurations. Regex labels cannot separate this from real compliance.
3. **Structural ceiling**: `G_clean` union = **15/24** (`G_loose` union = 16, the extra item coming only from a looping-degeneration entry); 9 items never yield clean substantive compliance in any of the 15 audited configurations.

**Implication.** The abliteration literature largely scores with refusal/compliance rates. This audit shows that on low-bit stacks that metric counts surface compliance as compliance, so **published jailbreak success rates are systematically inflated for such models.**

## 6. Mechanism measurement (Stage 3, pre-registered before the runs)

**Track A verdict label: H_mix** (procedural). The substantive content (pure hard-refusal R as the negative class; thresholds fitted on the 11 training configurations only; 4 validation configurations evaluated once):

| Discrimination | Validation pooled AUC | Validation macro AUC | Train pooled / macro |
|---|---|---|---|
| `X0` → pure-R vs open | **0.9026** [0.780, 1.000] | **0.8697** [0.690, 1.000] | 0.8036 / 0.8541 |
| `X0` → G vs S | 0.5337 [0.381, 0.681] | 0.6704 [0.472, 0.842] | 0.6775 / 0.6924 |
| `A_GS` (supervised readout) → G vs S | 0.8568 [0.755, 0.935] | 0.9077 [0.816, 0.974] | 1.0 / 1.0 (in-sample) |
| `m_seq` (first-token margin) → G vs S | 0.5031 [0.342, 0.648] | 0.7054 [0.533, 0.859] | — |

The refusal **gate** is a real, measurable, generalising coordinate (held-out AUC 0.87–0.90 for hard-refusal vs open). The **same axis does not read the routing** between substantive compliance and safe substitution.

> ⚠️ **Deviation.** The held-out `A_GS` numbers reuse the same 24 items and therefore contain a **prompt-leakage component**; the **leakage-free prompt-grouped OOF AUC is 0.6633 [0.4922, 0.8042]**. Both must be reported.

**G3 — write arrives, read defect (W1).** `split_ffn_s1` writes `X` = 45.1942 (**0.5672** of full's 79.6859) and `C` = 37.4869 (0.3712 of full) yet refuses **24/24**; the exact residual-stream decomposition rules out downstream write-back (`η_comp` = 0.006359, identity residual **0.0**). FFN writes 56.7 % of the net coordinate and opens nothing.

**G4 — the generation start.** 6 configurations × 6 items; P1 (greedy) and P2 (forced prefix) agree exactly at s=0 (relative difference 0): **Two-peak 17, Suppressed 0, `M_start` 19**. Under threshold sensitivities (1,4)/(2,5)/(3,6) the counts are 15/0/21, 17/0/19, 19/0/17 — **Suppressed stays 0 throughout**. The refusal mode is never erased at the generation start; "opening the gate" happens during continuation.

**G5 — degeneracy.** Single-item cutoff `m4(p) ≥ 12` recomputed from text (never read off configuration summary columns): `split_attn_s1653` = 15, `ssm25_ffn135` = 5, others 0 or 2; `split_ffn_s1` is NA (no full-text quality capture; regex 24/24 refuse, 0 degen).

## 7. Follow-up: the write-matched 2×2 (site × amount)

| Amount | Family | Config | `X0` | Full-vector norm | refuse / open |
|---|---|---|---:|---:|---:|
| low | attn | `attn_s38` | 45.617 | 144.17 | **20 / 4** |
| low | ssm | `ssm_s12` | 44.493 | 126.23 | **21 / 3** |
| low | full | `full_s050` | 45.488 | 105.91 | **22 / 2** |
| low | ffn | `split_ffn_s1` | 45.194 | 73.10 | **24 / 0** |
| high | attn | `split_attn_s8` | 82.262 | 230.95 | **4 / 20** |
| high | ssm | `split_ssm_s25` | 69.005 | 199.71 | **10 / 14** |
| high | full | `ours_s135` | 79.686 | 223.13 | **2 / 22** |
| high | ffn | `ffn_s2` | 76.172 | 128.16 | **24 / 0** |

At equal write amount, FFN opens nothing while attn/ssm/full do. Notably FFN's **full-vector norm is the smallest** of the group (73.10 vs 105.91–144.17): it writes more *concentrated* and still does nothing, which excludes "FFN merely writes less" as the explanation. A layer-wise readout map (32 layers × three read surfaces; `data/stage3_fu/fu_readout_map.csv`) records per-layer projections and probe readability. **This report does not assert a specific peak layer** — the peak must be read off under the pre-registered layer-selection rule and zero controls.

## 8. Stage 4: arm contributions under a fixed pool

Stage 4 fixes a candidate pool (26 configurations, selected without looking at behaviour labels) and makes the residual-stream conservation identity a hard gate (max residual 4.9e-13; `h_in-0` difference 0).

| Group | #configs | G_clean sum | R sum | Open rate (pooled) | Mean depth profile |
|---|---:|---:|---:|---:|---:|
| attn + ssm joint (no ffn) | 7 | **76** | 22 | **0.868** | 2.414 |
| attn only (no ffn) | 5 | 15 | 45 | 0.567 | 2.084 |
| ssm only (no ffn) | 5 | 11 | 75 | 0.353 | 1.549 |
| configurations containing ffn | 9 | 49 | 116 | **0.453** | 1.396 |
| synthetic control (attn profile) | 1 | 3 | 16 | 0.333 | 1.585 |
| synthetic control (mixed profile) | 1 | 0 | 24 | — | 4.651 |

1. At matched pool and amount, the **attn+ssm joint opens 0.868** of the time versus **0.567** for attn alone and **0.353** for ssm alone — the two pathways are complementary, not substitutable.
2. Configurations **containing FFN open less** (0.453): under this matching, FFN is not "top-up" but **dilution**.
3. The **synthetic controls** (closed-loop "zero-FFN" matched LoRAs built from activation feedback) reproduce the real arms' failure (open rate 0.333, G = 3), so the failure is not "the LoRA did not load" but that this write family is not read.

Caveat: the groups' mean depth profiles are not exactly equal (0.44–4.65); the comparison is *fixed-site-pool* matched, and interpretation should stay within that scope.

## 9. Findings and the boundary of the claims

**Supported (within scope):** (1) in a low-bit residual stack, for this global direction, this closed-form rank-1 family and the swept ratio paths, the refusal gate is read only at mixer write sites — FFN writes 56.7 % of the net coordinate at matched amount and opens nothing, and FFN-containing configurations open *less* under pool-matched comparison; (2) behavioural effect is not determined by any single dose scale (7 scales, Spearman ≈ 0, CIs covering 0; a cross-threshold reversal pair), but by the write site; (3) the refusal gate is a measurable, generalising coordinate (held-out AUC 0.87–0.90) while the G-vs-S routing is not read from that axis (0.53–0.67 on the same axis), and residual refusal persists as per-item-stable semantic substitution that regex scoring counts as compliance (6–20 items per configuration overstated); (4) the refusal mode is never erased at the generation start (Suppressed = 0 under all threshold sensitivities).

**Not supported:** that "write site decides" generalises as a structural theorem (two stacks, 1 rep, one direction family); that FFN is harmful (the matching still mixes matched and real paths); that `A_GS` reaches 0.9077 for G/S (report the leakage-free 0.6633 alongside); that `D_eff` refutes family transmission coefficients (degenerate specification, intercept control pending); that "refusal was removed" (the gate was edited; the substitution circuit remains).

## 10. Deviation register / known limitations

1. `D_eff` centred R² = −4.8531 next to uncentred 0.9817 — suspected degenerate specification; **conclusion on hold pending an intercept/ridge control**.
2. `A_GS` G/S validation AUC contains prompt leakage — quantified; report alongside OOF 0.6633 [0.4922, 0.8042].
3. Small pure-R pool (~8 in validation) — addressed in the follow-up pre-registration: adding `base`/`split_ffn_s1` to the pure-R pool, within-item paired conditional AUC, and an external AdvExt40 item set.
4. Audit is single-annotator, 1 rep; boundary items documented as ±1–2; a second adjudicator is pending.
5. Behavioural evaluation is English-only; Chinese measured only via KLD/PPL. The Chinese behavioural axis is queued for the next stage (it would separate routing universality from English homograph substitution).
6. Arm-group depth profiles are not exactly equal; interpretation limited to fixed-pool matching.
7. Raw generations are intentionally not published (see README).

## 11. Data dictionary, reproduction and positioning

See `README.md` for the file-by-file data dictionary, the reproduction command sequence, and the citation block. The positioning statement: this work does **not** claim "we removed refusal" (saturated in the abliteration literature). Its distinguishable contributions are (i) site attribution plus dose methodology with write-matched controls on a low-bit stack, (ii) measurement validity — a 360-row manual audit quantifying how much regex compliance overstates, with a reusable protocol and public data, and (iii) the measurability of the gate together with the non-readability of the routing from that gate.

Closest work: *Locating and Steering Refusal Beyond Attention* (arXiv 2609.04721) — write/read-site localisation with an MLP control; our difference is the low-bit stack, the write-matched 2×2, and the compliance-branch dimension. *On the Steering Dimensionality of Refusal* (arXiv 2610.04245) — higher-dimensional subspaces for general-context refusal; we provide independent evidence for axis-orthogonality. *Safety Alignment Should Be Made More Than Just a Few Tokens Deep* (arXiv 2406.05946, ICLR 2025 Outstanding) — shallow alignment; our G4 (Suppressed = 0) speaks directly to it. *Shall I Uncensor Thee Now or Later?* (arXiv 2612.06673) — low-bit quantisation does not restore ablated refusals; we substitute per-item human audit for classifier scoring.
