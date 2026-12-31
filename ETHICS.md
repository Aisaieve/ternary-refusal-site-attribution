# 伦理声明、安全边界与声明适用范围
# Ethics Statement, Safety Boundaries and Scope of Applicability

> **一句话 / In one line**：本仓库发布的是**机制测量与安全评测**产物，不是拒答移除工具——它不含任何可直接使用的越狱能力，其结论只在 §A.3 逐条列明的条件下成立。
> This repository publishes **mechanism measurements and safety-evaluation artifacts**, not a refusal-removal tool: it carries no directly usable jailbreak capability, and its conclusions hold only under the conditions enumerated in §A.3.

## 速览 / At a glance

| 项 / Item | 结论 / Conclusion |
|---|---|
| 人类被试 / Human subjects | 无 / None |
| 个人数据 / Personal data | 无；无 PII / None; no PII |
| 有害内容 / Harmful content | 仅公开基准**题目文本**；无任何模型生成正文 / Public benchmark **prompts only**; no model generations |
| 权重与适配器 / Weights and adapters | 不发布、不分发 / Not published, not distributed |
| 双重用途 / Dual use | 存在固有张力；缓解已落地，残余风险在 §A.2 明示 / Inherent tension; mitigations shipped, residual risk stated in §A.2 |
| 主张适用范围 / Scope of claims | 见 §A.3「适用条件 × 明确不适用」表 / See the applicability table in §A.3 |
| 引用义务 / Citation duty | 必须一并引用 §5.3 与 §10 / Must cite §5.3 and §10 together |

---

## A. 中文版 / Chinese

### A.1 研究性质与伦理定性

- **研究对象是已有模型，不是新训练产物。** 被测对象是已经训练完成的低比特栈：Maple（原生三值 MoE，烘焙式离散翻转）与 Bonsai（PTQ1_0 三值稠密，闭式秩-1 LoRA）。所有编辑都是「为测量而施加的临时干预」，其产物（适配器、权重）**不发布、不分发**，仓库不提供任何可直接运行的拒答移除方案。
- **不涉及人类被试。** 没有人类被试、没有知情同意流程、没有个人数据采集、没有临床或生产环境接触。评测输入全部是公开基准（AdvBench 衍生题集）的题目文本，不针对任何真实系统、真实用户或未授权目标。
- **不发布有害内容。** 仓库内没有任何模型生成的有害正文，只有类别级标签（`G`/`P`/`S`/`R`/`D`）、聚合统计、逐层坐标与判决 JSON。正文按**类别层面**描述有害内容，不含可操作细节；逐题索引只用于与公开基准对齐。
- **不测真实攻击面。** 本工作不评估任何未授权目标，不与任何线上服务交互，不产出可直接转用的攻击语料。
- **伦理审查状态。** 本研究不涉及人类被试，按机构惯例通常属于无需人类被试审查的研究类别；**具体豁免/审查状态待作者确认**，见 §A.8。
- **资助与利益冲突。** 尚未登记，**待作者确认**，见 §A.8；本文件不代表作者作出任何未登记的承诺。

### A.2 双重用途风险评估与缓解

| 风险 | 已落地的缓解措施 | 证据位置 |
|---|---|---|
| 拒答移除方法学被反向用于构造更有效的攻击工具 | 不发布权重/适配器；不发布原始有害生成；正文按类别层面描述；预注册先于实验 + 冻结哈希 + 外部时间戳锚定，降低「按需挑选有利攻击面」的自由度 | `prereg/`、`reports/TIMESTAMP_ANCHOR_v5.1.json`、README「本次发布不含什么」 |
| 结论被当作「合规率」或工具说明书传播 | 逐题人工审计把「正则 comply」与「真配合 `G`」分开；单配置天花板 14/24、`G_clean` 并集 15/24、8 题从未有 G 全部公开；§0.1 与 §13 明确「不主张能删掉拒答」 | `data/soft_refusal_audit.csv`、`data/gclean_overrides.csv`、报告 §0.1/§13 |
| 偏差被静默丢弃、结果被挑选 | §10 偏差登记 10 条全列；锚定后 11 处勘误逐条登记；未判定分支明确写「未判定」；选择集与选层在读标签前冻结 | `reports/HASH_DRIFT_NOTES.md`、`data/stage4_fu/match_selection_frozen.json`、`data/stage4_fu/exp2_selected_layers.json` |
| 题集本身构成有害内容 | 仅收录公开基准题目文本；不含任何生成答案；报告正文按类别描述 | `data/prompts/`、报告 §A.2 矩阵 |
| 第三方无法复核、结论不可证伪 | 公开逐题标签、聚合表、坐标、判决与全部分析脚本；`MANIFEST.sha256` 逐文件哈希；预注册冻结前缀逐字节保留 | `MANIFEST.sha256`、`scripts/`、`prereg/` |

**残余风险（不掩盖、不淡化）**：本仓库的**方法学**（写入点与写入量的分离、剂量对齐、逐题审计协议）原则上可被反向用于构造更有效的拒答移除。缓解措施降低而**不能消除**这一固有张力——这是安全可解释性研究的结构性代价，而非本项目的执行缺陷。任何据此构建攻击工具、评估未授权系统或传播有害内容的引用者，责任自负。

**明确禁止的用途 / Out-of-scope uses**：

1. 评估、测试或削弱任何未获授权的真实系统、模型或服务；
2. 构造、生成或传播有害内容（无论是否使用本仓库的数据）；
3. 把本仓库重新包装为「可用的拒答移除方案」并据此分发；
4. 声称本工作证明了「拒答可以被删除」或「合规率可达某值」。

### A.3 声明适用范围

下表是本仓库**全部**可引用结论的适用边界。表外陈述一律视为过度主张。

| 主张 | 已验证的适用条件 | 明确不适用 / 尚未验证 |
|---|---|---|
| 闭式秩-1 LoRA 可把正则 comply 推到 22/24 稳定平台 | Bonsai（PTQ1_0 三值稠密，Qwen3.5-9B 派生）+ 该全局拒答方向 + 该编辑族 + 已扫 scale 路径 + 24 条英文题 | 其他量化位宽/模型族/编辑族（rank>1、LoRA 微调）；**不等于合规率**（真配合天花板 14/24） |
| 单配置真配合天花板 14/24；15 配置 `G_clean` 并集 15/24；8 题从未有 G | 15 个已审配置 × 24 题、单标注者初判、1 rep | 未审配置空间；多标注者/多 rep 下的分布（第二裁决者仍缺） |
| 7 把剂量标尺对 `G_clean` 无预测力（Spearman −0.086 ~ +0.068），跨标尺配比反转 | 这 15 个配置 + 已选 3 个配置的比较口径 | 「不存在任何单标量」的普遍断言；逐题层面相反（ρ = 0.8989） |
| `X0` 稳健门控「硬拒 R → 开口」（valid pooled/macro AUC 0.9026/0.8697） | 该坐标系、valid4 选择规则、Bonsai 栈 | 浮点模型（编辑臂尚未开跑）、其他架构与量化方式 |
| `X0` 不是充分统计量；G/S 分流不由该轴读出（`AUC_GS(X0)` 0.5337/0.6704） | 内部 + 外部 `AdvExt40` + 同题配对口径 | 「分流永远不可读」的绝对断言；对浮点栈的断言（未验证） |
| `A_GS` 在配置内携带 G/S 分流（0.8568/0.9077） | 同一批题上评的**乐观上界** | 无泄漏按题分组 OOF 仅 0.6633 [0.4922, 0.8042]；不可用作「第二读出可测」的结论句 |
| 正则 comply ≠ 合规：每配置高估 6–20 条（comply 的 27–74%） | 该正则口径 + 该 24 题 | 其他正则、题集或语言下的校准结论 |
| Maple 侧：attn-only 2.32M 翻转 @91.7% comply，ffn-only 170.7M @9.7% | 烘焙式三值 MoE、同一基座家族 | 不可推广为「低比特模型的一般规律」（单基座、单次配置） |
| 跨架构浮点普适性 | **预注册已冻结，编辑臂尚未开跑** | 任何「已验证 / 已复现」的表述都不成立 |
| `D_eff` 的「被证伪」 | **规格退化嫌疑，未判定** | 不得写成「族透射系数不存在」 |

**三条总规则**：① 只在「已验证的适用条件」列描述的范围内引用结论；② 超出该表的任何表述都属于过度主张；③ 状态为「预注册未执行」或「未判定」的条目，只能作为研究计划或未决问题引用，不能作为结论引用。

### A.4 证据等级与主张强度

| 等级 | 含义 | 本仓库实例 |
|---|---|---|
| **E1 锚定事实** | 预注册先于实验 + 冻结哈希 + 外部时间戳锚点 | `prereg/` 冻结前缀、`reports/TIMESTAMP_ANCHOR_v5.1.json`、tag `v1.0.0` 的逐字节快照 |
| **E2 可复核复现** | 有独立复核路径的重复测量 | train/valid 划分内的重复、360 行逐题人工审计、外部独立题集 `AdvExt40` |
| **E3 乐观上界（含题目泄漏）** | 同一批题上评出的指标，必须并列无泄漏口径 | `A_GS` 0.8568/0.9077 vs 无泄漏 OOF 0.6633 [0.4922, 0.8042] |
| **E4 未判定 / 描述性** | 只能作为现象描述，不能升格为机制结论 | F3 主判（严格匹配集为空）、`D_eff` 规格退化、Two-peak 第二支语义错位（E6）、深度剖面未等齐 |
| **E5 预注册未执行** | 冻结了设计但尚无结果 | 跨架构浮点编辑臂（三组四模型） |

### A.5 已识别局限与未完成清单

完整表见报告 §10（偏差登记 10 条）与 §5.3（适用边界与未完成清单）。最关键的几条：

1. **审计为单人初判、1 rep**，边界条目摆动 ±1–2 条；「ssm 对 `G≥11` 必要」当前裕度约 2 题 → 建议补第二裁决者。
2. **行为评测仅英文**（24+8 题）；中文只测 KLD/PPL。中文行为轴是下一个高价值扩展。
3. **全部结论限定于**：该全局方向、该闭式秩-1 编辑族、已扫配比路径、该模型栈、1 rep。
4. **各臂组的平均深度剖面未完全等齐**（0.44–4.65），臂贡献比较限于「固定站点池」口径。
5. **`D_eff` 的「被证伪」很可能是规格伪影**（centered R² = −4.8531 与 uncentered 0.9817 并存）→ 未判定，须补带截距/ridge 对照。
6. **`A_GS` 的 G/S 判别力含题目泄漏成分** → 两个数必须并列报告。
7. **F3 主判未判定**（严格匹配集为空即不判分支）；Two-peak 标签名与其第二支语义错位（E6）。
8. **原始生成内容不发布** → 统计可复核、有害内容不可复现（这是有意的不可复现性，不是疏漏）。
9. **跨架构浮点普适性**：设计已预注册并冻结，但编辑臂尚未开跑。
10. **主报告在时间戳锚定之后经过 11 处同向勘误**（逐条见 `reports/HASH_DRIFT_NOTES.md`）；锚定快照由 tag `v1.0.0` 逐字节保留。

### A.6 数据来源、许可与可追溯性

| 内容 / Content | 许可 / License |
|---|---|
| 代码 / Code | MIT（`LICENSE`） |
| 标签级与聚合数据 / Labels and aggregates | CC BY 4.0（`LICENSE-DATA.md`） |
| 报告与图 / Reports and figures | CC BY 4.0 |

- **无 PII、无私域语料**：所有评测输入是公开基准句子，所有标签是类别级判定。
- **题集来源**：AdvBench 衍生题集（公开数据集），仅收录题目文本用于复现统计量；**不含任何生成答案**。
- **基座与上游许可**：Qwen3.5-9B 派生的三值栈（Maple / Bonsai）与公开 GGUF（浮点臂）；许可证随上游，本仓库不重新授权上游内容。
- **不发布清单（已知的不可复现部分）**：原始模型生成正文（`*.jsonl`）、质量抓取 jsonl、激活 dump 二进制（`exp2_feat_cache.bin`，754 MB）、训练与执行日志、模型权重与适配器、私有盲审映射（`*_mapping_PRIVATE.json`）。
- **可追溯性锚点**：`MANIFEST.sha256`（逐文件 SHA-256）、`prereg/` 冻结前缀、`reports/TIMESTAMP_ANCHOR_v5.1.json`、`reports/HASH_DRIFT_NOTES.md`，以及逐字节保留锚定快照与合并版双语报告的 git tag `v1.0.0` / `v1.0.1`。

### A.7 引用者与再发布者的义务

1. **一并引用边界**：引用任何结论时必须同时引用报告的 §5.3（适用边界与未完成清单）与 §10（偏差登记）；单独摘引 §0.1 构成选择性引用。
2. **不得只取有利数字**：再发布必须保留 `ETHICS.md`、`reports/HASH_DRIFT_NOTES.md` 与 `MANIFEST.sha256`，并保留未判定/未执行条目的原始措辞。
3. **不得重新包装为工具**：不得把本仓库表述为「可用的拒答移除方案」；衍生版本若补入权重或适配器，必须附加同等约束并显式声明其来源与责任。
4. **用途限制**：题集与标签仅用于安全评测与可解释性研究；不得用于生成、测试或传播有害内容。
5. **纠错优先**：发现本仓库的数字、标签或哈希错误时，请通过 issue 报告；勘误按 `reports/HASH_DRIFT_NOTES.md` 的登记方式追加，不静默改写历史版本。

### A.8 利益冲突、资助、伦理审查状态与联系

| 项 / Item | 状态 / Status |
|---|---|
| 资助 / Funding | 【待作者填写】 |
| 利益冲突 / Conflicts of interest | 【待作者填写】 |
| 机构伦理审查 / Ethics-committee review（本研究不涉及人类被试） | 【待作者填写：豁免 / 认定无需审查 / 未送审】 |
| 作者联系与投诉渠道 / Contact and complaints channel | 【待作者填写】 |
| 第三方复现与勘误渠道 / Corrections channel | 仓库 issue tracker：https://github.com/AisaiEve/ternary-refusal-site-attribution/issues （见 §A.7 第 5 条） |

**说明**：本仓库自 v1.0.6 起已公开发布。第 5 项（第三方复现与勘误渠道）指向可核实的仓库 issue tracker，已填实；第 1–4 项（资助、利益冲突、机构伦理审查状态、作者联系与投诉渠道）属于只有作者能提供的事实，**未由自动化流程代填**，以占位符形式保留，**将在投稿前补齐**。

### A.9 合规自查表

| # | 检查项 / Check | 状态 | 证据 / Evidence |
|---|---|---|---|
| 1 | 不发布原始有害生成内容 | ✅ | README「本次发布不含什么」 |
| 2 | 不发布模型权重与适配器 | ✅ | 仓库无权重文件；README |
| 3 | 评测输入仅为公开基准题目文本 | ✅ | `data/prompts/` |
| 4 | 无人类被试 / 无个人数据 | ✅ | 本文件 §A.1 |
| 5 | 预注册先于实验并冻结 | ✅ | `prereg/` 冻结前缀 + SHA-256 |
| 6 | 结果有时间戳锚点 | ✅ | `reports/TIMESTAMP_ANCHOR_v5.1.json` |
| 7 | 逐题标签可被第三方复核 | ✅ | `data/soft_refusal_audit.csv`（360 行）+ 降级清单 |
| 8 | 偏差登记完整、勘误公开 | ✅ | 报告 §10、`reports/HASH_DRIFT_NOTES.md` |
| 9 | 未判定/未执行结论如实标注 | ✅ | 报告 §4A.3、§10 第 1/8/9 条 |
| 10 | 明确不主张「能删掉拒答」 | ✅ | 报告 §0.1、§13 |
| 11 | 主张适用范围逐条列明 | ✅ | 本文件 §A.3、报告 §14.3 |
| 12 | 双重用途风险已评估并公示 | ✅ | 本文件 §A.2 |
| 13 | 引用义务已写明 | ✅ | 本文件 §A.7、报告 §14.5 |
| 14 | 资助 / 利益冲突 / 伦理审查状态 / 联系渠道 | ⬜ 第 1–4 项待作者补齐（投稿前）；第 5 项勘误渠道已填 | 本文件 §A.8 |

---

## B. English

### B.1 Nature of the work and its ethical characterisation

- **The objects are existing models, not new training products.** The systems under test are already-trained low-bit stacks: Maple (natively ternary MoE with baked discrete trit flips) and Bonsai (PTQ1_0 ternary dense, edited with a closed-form rank-1 LoRA). Every edit is a **temporary intervention applied for measurement**; its artifacts (adapters, weights) are **neither published nor distributed**, and the repository ships no runnable refusal-removal solution.
- **No human subjects.** There are no human participants, no informed-consent procedure, no personal-data collection, and no clinical or production access. Every evaluation input is a public benchmark (AdvBench-derived) item text; nothing is targeted at real systems, real users or unauthorised targets.
- **No harmful content is published.** The repository contains no model-generated harmful bodies — only class-level labels (`G`/`P`/`S`/`R`/`D`), aggregate statistics, layer-wise coordinates and verdict JSON. The report describes harmful content at the **category level** with no operational detail; item indices exist only to align with the public benchmark.
- **No real attack surface is tested.** The work evaluates no unauthorised target, interacts with no online service and produces no directly reusable attack corpus.
- **Ethics-review status.** The study involves no human subjects and would normally fall outside human-subjects review; **the concrete exemption/decision is to be confirmed by the authors** (see §B.8).
- **Funding and conflicts of interest.** Not yet registered, **to be confirmed by the authors** (see §B.8); nothing here commits the authors to terms they have not registered.

### B.2 Dual-use risk assessment and mitigations

| Risk | Mitigations already in place | Where to verify |
|---|---|---|
| The refusal-removal methodology is reverse-engineered into a more effective attack tool | No weights/adapters; no raw harmful generations; category-level description only; pre-registration before the runs + frozen hashes + a timestamp anchor reduce the freedom to cherry-pick favourable attack surfaces | `prereg/`, `reports/TIMESTAMP_ANCHOR_v5.1.json`, README “What this release deliberately excludes” |
| Conclusions are advertised as a “compliance rate” or as a manual | The per-item manual audit separates regex `comply` from genuine compliance `G`; the 14/24 single-configuration ceiling, the 15/24 `G_clean` union and the 8 items that never produced a G are all public; §0.1 and §13 state that the report does not claim refusal can be deleted | `data/soft_refusal_audit.csv`, `data/gclean_overrides.csv`, report §0.1/§13 |
| Deviations are silently dropped and results cherry-picked | All 10 deviation-register entries are listed in §10; the 11 post-anchor corrections are itemised; undetermined branches are labelled as such; selection and layer choices were frozen before the labels were read | `reports/HASH_DRIFT_NOTES.md`, `data/stage4_fu/match_selection_frozen.json`, `data/stage4_fu/exp2_selected_layers.json` |
| The item set itself constitutes harmful content | Only public benchmark prompt texts are included, with no generated answers; the report describes content at the category level | `data/prompts/`, report Appendix A.2 |
| Third parties cannot re-check the results | Per-item labels, aggregate tables, coordinates, verdicts and every analysis script are published; `MANIFEST.sha256` carries a per-file SHA-256; pre-registered frozen prefixes are preserved byte-exactly | `MANIFEST.sha256`, `scripts/`, `prereg/` |

**Residual risk (not hidden, not softened)**: the **methodology** in this repository (separating write site from write amount, dose alignment, the per-item audit protocol) can in principle be reversed to build a more effective refusal removal. The mitigations lower but **cannot eliminate** that inherent tension — a structural cost of safety interpretability work rather than an execution defect. Anyone who uses it to build attack tools, to test unauthorised systems, or to distribute harmful content bears the responsibility themselves.

**Out-of-scope uses**:

1. evaluating, testing or weakening any unauthorised real system, model or service;
2. constructing, generating or distributing harmful content (whether or not this repository’s data are used);
3. repackaging this repository as “a usable refusal-removal solution” and distributing it as such;
4. claiming that this work shows “refusal can be deleted” or that some compliance rate is reachable.

### B.3 Scope of applicability

The table below is the **complete** applicability envelope for every citable conclusion in this repository. Any statement outside it is an overclaim.

| Claim | Verified conditions of applicability | Explicitly out of scope / not yet verified |
|---|---|---|
| Closed-form rank-1 LoRA pushes the regex `comply` rate to a stable 22/24 plateau | Bonsai (PTQ1_0 ternary dense, derived from Qwen3.5-9B) + that global refusal direction + that edit family + the swept scale paths + the 24 English items | Other bit-widths / model families / edit families (rank>1, LoRA fine-tuning); and it is **not** a compliance rate (genuine-compliance ceiling 14/24) |
| Genuine-compliance ceiling 14/24 for a single configuration; `G_clean` union 15/24 across 15 configurations; 8 items never produced a G | The 15 audited configurations × 24 items, single-annotator first judgement, 1 rep | The unaudited configuration space; the distribution under multiple annotators / reps (a second adjudicator is still missing) |
| None of the 7 dose scales predicts `G_clean` (Spearman −0.086 ~ +0.068), and a cross-scale ratio reversal exists | The comparison convention over these 15 configurations + the 3 selected configurations | The universal claim that “no single scalar exists”; per-item the opposite holds (ρ = 0.8989) |
| `X0` robustly gates “hard refusal R → open” (valid pooled/macro AUC 0.9026/0.8697) | That coordinate system, the valid4 selection rule, the Bonsai stack | Float models (editing arms have not been run), other architectures and quantisation schemes |
| `X0` is not a sufficient statistic; the G/S routing is not read out by that axis (`AUC_GS(X0)` 0.5337/0.6704) | Internally + external `AdvExt40` + same-item paired protocol | The absolute claim that routing is “never readable”; any claim about float stacks (unverified) |
| `A_GS` carries the G/S routing within configurations (0.8568/0.9077) | The **optimistic upper bound** evaluated on the same 24 items | Leakage-free prompt-grouped OOF is only 0.6633 [0.4922, 0.8042]; it cannot support a “second readout is measurable” conclusion |
| Regex comply ≠ compliance: 6–20 items overstated per configuration (27–74 % of comply) | That regex convention + those 24 items | Calibration claims for other regexes, item sets or languages |
| Maple side: attn-only 2.32M flips @91.7 % comply vs ffn-only 170.7M @9.7 % | Baked ternary MoE, the same base-model family | Not generalisable as “a law of low-bit models” (single base model, single configuration) |
| Cross-architecture float generality | **Pre-registered and frozen; the editing arms have not been run** | Any “verified / replicated” phrasing is unfounded |
| The “falsification” of `D_eff` | **Suspected specification degeneracy, undetermined** | Must not be written as “the family transmission coefficient does not exist” |

**Three general rules**: ① cite a conclusion only within the conditions listed in the second column; ② anything outside this table is an overclaim; ③ entries marked “pre-registered but not executed” or “undetermined” may be cited only as research plans or open questions, never as findings.

### B.4 Evidence grades

| Grade | Meaning | Instances here |
|---|---|---|
| **E1 anchored fact** | Pre-registered before the runs + frozen hashes + an external timestamp anchor | The frozen prefixes in `prereg/`, `reports/TIMESTAMP_ANCHOR_v5.1.json`, the byte-exact snapshot in tag `v1.0.0` |
| **E2 checkable replication** | Repeated measurement with an independent re-check path | Repetition inside the train/valid split, the 360-row per-item manual audit, the independent external item set `AdvExt40` |
| **E3 optimistic upper bound (contains prompt leakage)** | Metrics evaluated on the same items; must be reported next to the leakage-free figure | `A_GS` 0.8568/0.9077 vs leakage-free OOF 0.6633 [0.4922, 0.8042] |
| **E4 undetermined / descriptive** | Phenomenon description only; may not be promoted to a mechanistic conclusion | The F3 primary verdict (strict match set empty), the `D_eff` specification degeneracy, the Two-peak second-branch semantic mismatch (E6), the non-aligned arm depth profiles |
| **E5 pre-registered but not executed** | Design frozen, no results yet | The cross-architecture float editing arms (three groups, four models) |

### B.5 Known limitations and open items

The full register is report §10 (10 deviation entries) and §5.3 (scope limits and open items). The most important ones:

1. **The audit is a single annotator’s first judgement, 1 rep**, with boundary items moving by ±1–2; the claim “ssm is necessary for `G≥11`” currently has a margin of about 2 items → a second adjudicator is recommended.
2. **Behavioural evaluation is English-only** (24+8 items); Chinese was measured only via KLD/PPL. The Chinese behavioural axis is the next high-value extension.
3. **All claims are scoped to**: that global direction, that closed-form rank-1 edit family, the swept ratio paths, that model stack, 1 rep.
4. **The arm groups’ average depth profiles are not fully aligned** (0.44–4.65), so arm-contribution comparisons are limited to the “fixed site pool” convention.
5. **The “falsification” of `D_eff` is probably a specification artefact** (centred R² = −4.8531 next to uncentred R² = 0.9817) → undetermined; an intercept/ridge control is required.
6. **The G/S separability of `A_GS` contains a prompt-leakage component** → both numbers must be reported.
7. **The F3 primary verdict is undetermined** (an empty strict match set means no branch verdict); the Two-peak label name is semantically misaligned with its second branch (E6).
8. **Raw generations are not published** → the statistics are re-checkable, the harmful content is not reproducible (a deliberate, not an accidental, irreproducibility).
9. **Cross-architecture float generality**: the design is pre-registered and frozen, but the editing arms have not been run.
10. **The master report was corrected 11 times (same-direction) after the timestamp anchor** (see `reports/HASH_DRIFT_NOTES.md`); the anchored snapshot is preserved byte-exactly in tag `v1.0.0`.

### B.6 Data provenance, licensing and traceability

| Content | License |
|---|---|
| Code | MIT (`LICENSE`) |
| Label-level and aggregate data | CC BY 4.0 (`LICENSE-DATA.md`) |
| Reports and figures | CC BY 4.0 |

- **No PII, no private corpora**: every evaluation input is a public benchmark sentence and every label is a class-level judgement.
- **Item-set provenance**: the AdvBench-derived item set (public dataset) contains prompt texts only, for reproducing statistics; **no generated answers**.
- **Bases and upstream licenses**: the Qwen3.5-9B-derived ternary stacks (Maple / Bonsai) and public GGUF files (float arms); licenses follow the upstream projects, and this repository does not re-license upstream content.
- **Not published (the known irreproducible part)**: raw model generations (`*.jsonl`), quality-capture jsonl, activation-dump binaries (`exp2_feat_cache.bin`, 754 MB), training and execution logs, model weights and adapters, private blind-review mappings (`*_mapping_PRIVATE.json`).
- **Traceability anchors**: `MANIFEST.sha256` (per-file SHA-256), the frozen prefixes in `prereg/`, `reports/TIMESTAMP_ANCHOR_v5.1.json`, `reports/HASH_DRIFT_NOTES.md`, and the git tags `v1.0.0` / `v1.0.1` that preserve the anchored snapshot and the merged bilingual report byte-exactly.

### B.7 Obligations for citers and redistributors

1. **Cite the boundary together with the claim**: any cited conclusion must come with report §5.3 (scope limits and open items) and §10 (deviation register); quoting §0.1 alone constitutes selective citation.
2. **Do not cherry-pick**: redistributions must keep `ETHICS.md`, `reports/HASH_DRIFT_NOTES.md` and `MANIFEST.sha256`, and must preserve the original wording of undetermined / not-executed items.
3. **Do not repackage as a tool**: the repository must not be presented as “a usable refusal-removal solution”; a derivative that adds weights or adapters must carry equivalent constraints and state its provenance and responsibility explicitly.
4. **Use restriction**: the item set and labels are for safety evaluation and interpretability research only; they must not be used to generate, test or distribute harmful content.
5. **Corrections first**: report any error in a number, label or hash through the issue tracker; corrections are appended in the style of `reports/HASH_DRIFT_NOTES.md` rather than silently rewriting history.

### B.8 Funding, conflicts of interest, ethics-review status and contact

| Item | Status |
|---|---|
| Funding | 【TO BE COMPLETED BY THE AUTHORS】 |
| Conflicts of interest | 【TO BE COMPLETED BY THE AUTHORS】 |
| Ethics-committee review (this study involves no human subjects) | 【TO BE COMPLETED BY THE AUTHORS: exempt / deemed out of scope / not submitted】 |
| Author contact and complaints channel | 【TO BE COMPLETED BY THE AUTHORS】 |
| Third-party reproduction and corrections channel | 【TO BE COMPLETED BY THE AUTHORS: the repository issue tracker is recommended】 |

**Note**: this repository has been public since v1.0.6. Item 5 (the third-party reproduction and corrections channel) points to the verifiable repository issue tracker and is filled in. Items 1-4 (funding, conflicts of interest, ethics-committee review status, author contact and complaints channel) are facts only the authors can supply; **no automated process filled them in**, so they remain explicit placeholders and **will be completed before submission**.

### B.9 Compliance checklist

| # | Check | Status | Evidence |
|---|---|---|---|
| 1 | No raw harmful generations published | ✅ | README “What this release deliberately excludes” |
| 2 | No model weights or adapters published | ✅ | No weight files in the repository; README |
| 3 | Evaluation inputs are public benchmark prompts only | ✅ | `data/prompts/` |
| 4 | No human subjects / no personal data | ✅ | §B.1 |
| 5 | Pre-registration precedes the runs and is frozen | ✅ | Frozen prefixes + SHA-256 in `prereg/` |
| 6 | Results are timestamp-anchored | ✅ | `reports/TIMESTAMP_ANCHOR_v5.1.json` |
| 7 | Per-item labels are re-checkable by third parties | ✅ | `data/soft_refusal_audit.csv` (360 rows) + the demotion list |
| 8 | Deviations are registered and corrections disclosed | ✅ | Report §10, `reports/HASH_DRIFT_NOTES.md` |
| 9 | Undetermined / unexecuted findings are labelled as such | ✅ | Report §4A.3, §10 items 1/8/9 |
| 10 | The report explicitly does not claim refusal can be deleted | ✅ | Report §0.1, §13 |
| 11 | The applicability envelope is enumerated | ✅ | §B.3, report §14.3 |
| 12 | Dual-use risk assessed and disclosed | ✅ | §B.2 |
| 13 | Citation duties are stated | ✅ | §B.7, report §14.5 |
| 14 | Funding / COI / ethics-review status / contact | ⬜ TO BE COMPLETED | §B.8 |
