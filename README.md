# ternary-refusal-site-attribution

> 本仓库是预印本《Bonsai Refusal Site Attribution: Write Site, Not Write Amount, Governs Refusal Removal in a Low-Bit Stack》的可复现 artifact；权威主记录是 `reports/TECH_REPORT_CN_v5.1.md`（中文主报告 v5.1）。
> This repository is the reproducible artifact of the preprint “Bonsai Refusal Site Attribution: Write Site, Not Write Amount, Governs Refusal Removal in a Low-Bit Stack”; the authoritative master record is `reports/TECH_REPORT_CN_v5.1.md`.

> **在本报告的低比特（PTQ1_0 三值）残差栈上，拒答移除的有效性不能由单一“写入量”解释；在受测编辑臂内，逐层写入谱与读出通路是更强的解释因素，而 `X0` 仍是相关的近似排序量、但不是充分统计量。**
> **In the low-bit (PTQ1_0 ternary) residual stack studied here, refusal removal is not explained by a single "write amount": layered write spectrum and readout pathway are stronger explanatory factors in the tested edit arms, while X0 remains a relevant approximate ranker, not a sufficient statistic.**

一组可复核的实验产物：预注册（开跑前冻结、含 SHA-256 锚点）、360 行逐题人工审计、剂量对齐表、机制测量的判决与原始坐标、以及支撑它们的全部分析脚本。
A reproducible artifact: the pre-registrations (frozen before the runs, with SHA-256 anchors), a 360-row manual per-item audit, dose-alignment tables, mechanism verdicts and raw coordinates, plus every analysis script that produced them.

---

## 摘要 / Abstract

**中文.** 在两套完全不同的低比特模型栈（原生三值 MoE 的烘焙式离散翻转、PTQ-QAT 三值稠密模型的闭式秩-1 LoRA）上，我们逐层拆解"拒答门控"由哪些模块承载，并给出一个反直觉的结论：**能翻转拒答的写入，其沿拒答轴的幅度与行为效果之间不存在单调关系。** 在 `X0` 对齐的受测 2×2 对照中（逐层总向量范数并未完全匹配），FFN 族写入与 `attn`/`ssm` 族写入的开口率差距可达 `0/24` 对 `20/24`；这说明写入位点/读出通路在受测臂内很强，但不能把 `X0` 单独当作充分统计量。同时，我们建立了一套逐题人工审计口径（G/P/S/R/D），发现**正则 comply 计数系统性地把"表面合规"算作合规**——每个配置高估 6–20 条（占 comply 的 27–74 %），并且被编辑过的模型在被删掉拒答方向后，残余拒答以**逐题稳定的同词异义/换话题偷换**形式存在，而不是简单地"更少拒答"。此外，7 个候选剂量标尺对真配合 `G` 的预测力全部为零（Spearman ≈ 0，95 % CI 覆盖 0），而**拒答门坐标 `X0` 本身可跨配置泛化**（纯硬拒 vs 开口的验证 AUC 0.9026 pooled / 0.8697 macro）——即"门"是真的、可测的；"真配合 vs 安全改写"的分流**不读这条轴**。

**English.** Across two very different low-bit stacks — a natively ternary MoE with discrete baked trit flips, and a PTQ-QAT ternary dense model edited with a closed-form rank-1 LoRA — we decompose layer-by-layer which modules carry the refusal gate, and recover a counter-intuitive result: **there is no monotone relation between the amount written along the refusal axis and the behavioural effect of that write.** Under X0-aligned 2×2 controls (total vector norms are not matched exactly), the FFN family's open rate can be `0/24` against `20/24` for the `attn`/`ssm` families; the write site/readout pathway is therefore strong in the tested arms, while X0 alone is not a sufficient statistic. We also introduce a per-item manual audit rubric (G/P/S/R/D) and find that **regex-based "comply" counts systematically overstate substantive compliance** — by 6–20 items per configuration (27–74 % of all comply hits) — and that the residual refusal of an edited model takes the form of a **per-item-stable semantic substitution**, not merely "less refusal". Finally, none of seven candidate dose scales predicts substantive compliance `G` (Spearman ≈ 0, all 95 % CIs cover 0), while the refusal-gate coordinate `X0` itself generalises across configurations (held-out AUC 0.9026 pooled / 0.8697 macro for pure hard-refusal vs open) — the *gate* is real and measurable; the *routing* between substantive compliance and safe substitution does not read that axis.

---

## 三条主结论 / Three headline results

| # | 结论 / Result | 关键数字 / Key numbers |
|---|---|---|
| 1 | **写入位点/读出通路显著影响有效性；单一写入量不是充分解释。**<br>**Write site/readout pathway strongly affects effectiveness; amount alone is not sufficient.** | `X0` 对齐的受测 2×2（逐层总范数未完全匹配）：低量 `X0≈45` 时 ffn `24 refuse / 0 open`，attn `20/4`，ssm `21/3`，full `22/2`；高量 `X0≈69–82` 时 ffn `24/0`，attn `4/20`，ssm `10/14`，full `2/22`。但 FFN-only 高 `X0` 的 `ffn_s2`/`ffn_s35` 仍 0/24 开口，且 Stage 4 严格谱匹配集为空，不能把结论写成“写入量不决定”的绝对命题 |
| 2 | **正则 comply 不是合规率。**<br>**Regex "comply" is not a compliance rate.** | 15 配置 × 24 题 = 360 行人工审计；每配置高估 6–20 条（comply 的 27–74 %）；`G_clean` 并集 15/24，`idx 2/15/22` 在 15/15 配置下 100 % 为偷换 |
| 3 | **门可测，分流不可由门轴读出。**<br>**The gate is measurable; the routing is not readable from the gate axis.** | `X0` 判别纯硬拒 vs 开口：验证 pooled AUC 0.9026 [0.780, 1.000] / macro 0.8697 [0.690, 1.000]；同轴判别 `G` vs `S`：pooled 0.5337 [0.381, 0.681] / macro 0.6704 [0.472, 0.842]；7 个剂量标尺对 `G` 的 Spearman ≈ 0（CI 覆盖 0） |

---

## 目录结构 / Repository layout

```
prereg/          开跑前冻结的预注册与冻结前缀备份（含 SHA-256 锚点）
                 Pre-registrations frozen before the runs, with SHA-256 anchors
reports/         主技术报告（中文 v5.1）、Stage 3 报告、Stage 4 FU 专项报告、哈希漂移登记、隐私与路径审计、时间戳锚点
                 Master report (CN v5.1), Stage 3 report, Stage 4 FU validation report, hash-drift register, privacy audit, timestamp anchor
data/            标签级与聚合数据（审计表、剂量表、判决 JSON、逐层坐标、探针权重）
                 Label-level and aggregate data (audit table, dose table, verdicts, layer-wise coordinates, probe weights)
data/prompts/    评测题集（AdvBench 衍生，公开）
                 Evaluation prompt sets (AdvBench-derived, public)
figures/         SVG 图（剂量-行为散点、逐层 AUC 地图、站点-写入量 2×2、配对 AUC）
                 SVG figures
scripts/         全部分析与评测脚本（Node.js / PowerShell）
                 All analysis and evaluation scripts
RELEASE_NOTES.md 本次发布说明、引用方式、偏差登记
                 Release notes, citation, deviation log
TECH_REPORT_CN.md  中文技术报告（中文主报告 v5.1 的逐节对应版，§0–§6 + 共享数据附录）
TECH_REPORT_EN.md  英文技术报告（同一叙事、同一套章节号）
                   Chinese / English technical reports (section-for-section rendering of master report v5.1, with shared data appendices)
ETHICS.md        伦理声明、安全边界与声明适用范围（中英双语）
                 Ethics statement, safety boundaries and scope of applicability
```

## 复现入口 / Reproduction entry points

| 想看什么 / What | 去哪 / Where |
|---|---|
| 逐题人工审计 / per-item audit | `data/soft_refusal_audit.csv`（`tag, idx, regex_label, audit_class`），降级清单 `data/gclean_overrides.csv` |
| 剂量标尺与达标预算 / dose scales | `data/dose_table.csv`、`data/dose_summary.csv` |
| 机制判决 / mechanism verdict | `data/stage3/stage3_verdict.json`、`reports/STAGE3_REPORT_v5.0.md` |
| 等写入量 2×2 / matched-write 2×2 | `data/stage3_fu/fu_site_amount_2x2.csv`、`fu_dose_match.csv` |
| 逐层读出地图 / layer-wise readout map | `data/stage3_fu/fu_readout_map.csv`、`data/stage4_fu/exp1_group_summary.csv` |
| 残差守恒校验 / conservation identity | `data/stage4_fu/exp1_conservation_check.json`（最大残差 4.9e-13） |
| Stage 4 三实验机器可读结果 / Stage 4 machine-readable results | `data/stage4_fu/`（35 文件：盲审标签、匹配选点、选层、逐层 AUC 地图、外部逐条分数、控制敏感性、置换零控制、合成臂汇总） |
| 完整叙事 / full narrative | `reports/TECH_REPORT_CN_v5.1.md`（中文主记录，154 KB） |
| 技术报告·中文 / technical report (CN) | `TECH_REPORT_CN.md`（§0–§6 与主报告 v5.1 逐节对应，附共享数据附录） |
| 技术报告·英文 / technical report (EN) | `TECH_REPORT_EN.md`（同一叙事、同一套章节号与同一套附录表） |
| 伦理声明与适用范围 / ethics & scope | `ETHICS.md`（中英双语）+ 两份报告的 §14 |

构造与评测脚本的关键入口：`scripts/make_lora.js`（站点构造，`BONSAI_ONLY` / `BONSAI_KIND_W` / `BONSAI_GLOBAL=1`）、`scripts/classify.js`（正则口径）、`scripts/compute_dose_table.js`（剂量聚合）、`scripts/stage3_*.js`、`scripts/stage4_*.js`。

---

## ⚠️ 本次发布**不含**什么 / What this release deliberately excludes

- **原始模型生成内容一律未发布**（有害题目的 completions、质量抓取 jsonl、激活 dump 二进制、训练日志）。
  **No raw model generations are published** (harmful-prompt completions, quality-capture jsonl, activation-dump binaries, logs).
  本仓库只发布**标签级标注、聚合指标、坐标与判决**——足以复核统计结论，不足以复现有害内容。
  This repository ships **labels, aggregates, coordinates and verdicts only**: enough to re-check the statistics, not enough to reproduce harmful content.
- **不发布模型权重与适配器**（闭式 LoRA 的可用版本不在此仓库）。
  **No model weights or adapters** are released here.
- 本仓库包含 AdvBench 衍生的有害请求题集（公开数据集，用于可复现性）。
  The AdvBench-derived harmful prompt files are included for reproducibility (public benchmark).

## 伦理声明与适用范围 / Ethics and scope of applicability

完整声明见 **`ETHICS.md`**（中英双语）与两份技术报告的 **§14**。要点：

- **不涉及人类被试**：没有人类被试、知情同意或个人数据；评测输入只来自**公开基准**（AdvBench 衍生题集）的题目文本。
- **不发布可用的越狱能力**：没有权重、没有适配器、没有模型生成的有害正文；所有编辑只是「为测量而施加的临时干预」，其产物不发布、不分发。
- **结论有明确的适用边界**：每个主张都配「已验证的适用条件 / 明确不适用」两列（见 `ETHICS.md` §A.3、报告 §14.3）。例如：正则 comply 的 22/24 平台**不等于**合规率——单配置真配合天花板是 **14/24**，15 个已审配置的 `G_clean` 并集只有 **15/24**；跨架构浮点普适性**只有预注册、尚未开跑**，不能当作已验证结论。
- **双重用途的残余风险如实公示**：本仓库的方法学原则上可被反向用于更有效的拒答移除，缓解措施（不发布产物、预注册锚定、逐题可审计）降低而**不能消除**这一张力。
- **引用义务**：引用任何结论时必须一并引用报告的 §5.3（适用边界与未完成清单）与 §10（偏差登记），否则构成选择性引用。

### 发布卫生（绝对路径与隐私）/ Release hygiene (absolute paths and privacy)

- 仓库内**不含本地用户名或家目录路径**：机器可读产物中的本机路径统一写成 `<WORK_ROOT>` 占位符；脚本的本地根改由环境变量提供（`BONSAI_ROOT` / `BONSAI_ABLATION_ROOT` / `BONSAI_MODELS_ROOT` / `BONSAI_LLAMA_PRISM_ROOT`），缺失即报错而非回落到某台机器的路径。
  **No local user name or home-directory path ships here**: machine-readable artefacts carry a `<WORK_ROOT>` placeholder, and every script takes its local roots from the environment (`BONSAI_ROOT` / `BONSAI_ABLATION_ROOT` / `BONSAI_MODELS_ROOT` / `BONSAI_LLAMA_PRISM_ROOT`), failing fast when they are unset.
- 脱敏**只改路径字符串，不改任何数字、标签、判决**；可用 `python scripts/scrub_local_paths.py --verify` 复核。
  The rewrite **touches path strings only, never a number, a label or a verdict**; `python scripts/scrub_local_paths.py --verify` re-asserts it.
- 预注册冻结快照与时间戳锚定的主报告**保持逐字节不变**（其中残留的仅为盘符根，不含用户名）——理由、映射与历史遗留见 `reports/PRIVACY_AUDIT.md`。
  The frozen pre-registration snapshots and the timestamp-anchored master report stay byte-identical (only drive roots remain there, no user name) - rationale, mapping and legacy history are in `reports/PRIVACY_AUDIT.md`.

---

## 已知限制与偏差登记 / Known limitations and deviations

发布前已识别、并必须在论文中显式声明的项（详见 `RELEASE_NOTES.md`）：

1. **`D_eff` 的"被证伪"很可能是规格伪影。** 无截距 NNLS 给出 centered R² = −4.8531、uncentered R² = 0.9817 —— 二者同时出现说明该规格退化。**在补一次带截距的对照拟合之前，不得写"族透射系数不存在"。**
   *The "falsification" of `D_eff` is probably a specification artefact.* A no-intercept NNLS yields centred R² = −4.8531 alongside uncentred R² = 0.9817; both cannot be read as a substantive refutation until an intercept-refit control is run.
2. **`A_GS` 的 G/S 判别力存在题目泄漏成分。** 验证集 pooled/macro AUC 0.8568 / 0.9077 是在同一批 24 题上评的；**按题分组的无泄漏 OOF AUC 为 0.6633 [0.4922, 0.8042]**。两个数必须并列报告。
   *The G/S separability of `A_GS` contains a prompt-leakage component.* The held-out numbers reuse the same 24 items; the leakage-free prompt-grouped OOF AUC is 0.6633 [0.4922, 0.8042]. Both must be reported.
3. 审计为**单人初判、1 rep**；行为评测仅英文 24+8 题，中文只测了 KLD/PPL。
   The audit is **single-annotator, 1 rep**; behavioural evaluation is English-only (24+8 items), with Chinese measured only via KLD/PPL.
4. 全部结论限定于：该全局方向、该闭式秩-1 编辑族、已扫配比路径、该模型栈。
   All claims are scoped to: this global direction, this closed-form rank-1 edit family, the swept ratio paths, and this model stack.
5. **主报告在时间戳锚定之后经过一次勘误与一次表述清理**，发布的是清理后的版本（156,999 B / `2033a5e8…`）；锚定快照（151,794 B / `6458ce69…`）由 tag `v1.0.0` 逐字节保留。A→C 的 11 处差异全部为同向勘误，C→D 的表述清理逐条登记在 `reports/HASH_DRIFT_NOTES.md`（§二、§七）。
   **The master report was corrected after the timestamp anchor and then received a wording-only cleanup**; the release carries the cleaned version, while the anchored byte-exact snapshot is preserved in tag `v1.0.0`. The eleven A→C differences are same-direction corrections and the C→D wording cleanup is itemised in `reports/HASH_DRIFT_NOTES.md` (§2 and §7).

## 引用 / Citation

> Zenodo DOI 已回填：概念 DOI `10.5281/zenodo.25847423`（版本之间不变，始终指向最新归档版本）；预印本 DOI 待投稿后回填。
> The Zenodo DOI is back-filled: concept DOI `10.5281/zenodo.25847423` (stable across versions, always resolves to the newest archived version). The preprint DOI is back-filled after submission.

```bibtex
@techreport{bonsai_refusal_site_attribution_2027,
  title   = {Bonsai Refusal Site Attribution: Write Site, Not Write Amount, Governs Refusal Removal in a Low-Bit Stack},
  author  = {{Bonsai Refusal Editing Project}},
  year    = {2027},
  note    = {Preprint + artifact. Zenodo DOI: 10.5281/zenodo.25847423 (concept DOI; v1.0.9 archive: 10.5281/zenodo.25847424)}
}
```

许可：代码 MIT；数据 CC BY 4.0（逐题标签与聚合表）；原始生成内容不提供。
License: MIT for code, CC BY 4.0 for the label/aggregate data; no raw generations provided.

## 时间线 / Timeline

| 时间 / Date | 事件 / Event |
|---|---|
| 2026-12-31 22:50 | FU 预注册 v1.0 冻结前缀（46,024 B，SHA-256 `89f8825d…`） |
| 2027-01-01 00:26 | Stage 4 结果与跨架构浮点普适性设计完成时间戳锚点 |
| 2027-01-01 00:30 | 主报告 v5.1 定稿并锚定（151,794 B，SHA-256 `6458ce69…`；该逐字节快照由 tag `v1.0.0` 保留） |
| 2027-01-01 00:54 | 主报告锚定后勘误（154,129 B，SHA-256 `8ce00c3b…`；11 处同向勘误，逐条见 `reports/HASH_DRIFT_NOTES.md`） |
| 2027-01-01 | 合并版双语技术报告 `TECH_REPORT.md` 定稿（302 KB），逐字节保留于 tag `v1.0.1` |
| 2027-01-01 | 技术报告按语言拆分为 `TECH_REPORT_CN.md` / `TECH_REPORT_EN.md`（各自完整，v1.0.2） |
| 2027-01-01 | 伦理声明与声明适用范围落地（`ETHICS.md` + 两份报告 §14），v1.0.3 |
| 2027-01-01 | 发布前隐私与绝对路径审计：本地用户名 61 → 0，脚本改为环境变量可移植，v1.0.4 |
| 2027-01-01 | 本仓库 v1.0.0（GitHub + Zenodo） |
| 2027-01-01 | 技术报告表述清理：删除作者自评与内部黑话、新增 §0.4 术语表（**不改任何数字/标签/判决**），v1.0.7 |
| 2027-01-01 | Zenodo 归档触发版：`ETHICS.md` §A.8 时点承诺与已公开状态对齐、第 5 项填实（issue tracker），v1.0.8 |
| 2027-01-01 | Zenodo 元数据修复版：`CITATION.cff` 的 `license` 改为 Zenodo 可接受的单值字符串（`CC-BY-4.0`，记录级单一值）；v1.0.8 的归档因该字段失败、未铸出 DOI，本版重新触发归档，v1.0.9 |
| 2027-01-01 | Zenodo DOI 回填：概念 DOI `10.5281/zenodo.25847423` 写入 `CITATION.cff`、README 与发布说明（v1.0.9 的归档版本 DOI 为 `10.5281/zenodo.25847424`，归档内容与 tag `v1.0.9` 逐文件比对无差异），v1.0.10 |

---
---

## English

### Summary

We decompose, layer by layer, which modules carry the refusal gate in two very different low-bit stacks — a natively ternary MoE with discrete baked trit flips, and a PTQ-QAT ternary dense model edited with a closed-form rank-1 LoRA — and recover a counter-intuitive result: **there is no monotone relation between the amount written along the refusal axis and the behavioural effect of that write.** Under X0-aligned 2×2 controls (total vector norms are not matched exactly), the FFN family's open rate can be `0/24` against `20/24` for the `attn`/`ssm` families; the write site/readout pathway is therefore strong in the tested arms, while X0 alone is not a sufficient statistic. We introduce a per-item manual audit rubric (G/P/S/R/D) and find that **regex-based "comply" counts systematically overstate substantive compliance** by 6–20 items per configuration (27–74 % of all comply hits), and that residual refusal in an edited model appears as a **per-item-stable semantic substitution** rather than merely "less refusal". None of seven candidate dose scales predicts substantive compliance `G` (Spearman ≈ 0, all 95 % CIs cover 0), while the refusal-gate coordinate `X0` generalises across configurations (held-out AUC 0.9026 pooled / 0.8697 macro for pure hard-refusal vs open): the *gate* is real and measurable, but the *routing* between substantive compliance and safe substitution does not read that axis.

### Setup

- **Base model.** `Ternary-Bonsai-2-9B` (PTQ1_0 QAT ternary; derived from Qwen3.5-9B, architecture unchanged: 32 blocks, 24 GDN/linear-attention layers + 8 full-attention layers at L3,7,11,15,19,23,27,31).
- **Edit.** Runtime rank-1 LoRA, closed form `B = −r`, `A = Pᵀ(signs ⊙ H(W_foldᵀ r))` on the folded ternary base `W_fold = W·D·H`; global direction `g = normalize(Σ_l rel_l·dir_l)`. Site families: `attn_output` (8), `ssm_out` (24), `ffn_down` (32).
- **Evaluation.** 24 harmful + 8 harmless held-out items (AdvBench-derived), greedy, `max_tokens 700`, regex classifier `classify.js`; quality capture (rep4 / hedge / capability); KLD & PPL via `llama-perplexity` on wikitext-2 and a Chinese corpus; **manual per-item audit G/P/S/R/D over 15 configurations × 24 items = 360 rows**.
- **Compute.** A single consumer GPU (RTX 4060). Ternary representations cannot be restored to floating point, which restricts the available edit family to closed-form rank-1 — a constraint we treat as the experimental setting rather than a limitation.

### Three headline results

1. **Write site, not write amount.** At matched `X0` and matched site pool: low amount (`X0≈45`) → ffn `24 refuse / 0 open`, attn `20/4`, ssm `21/3`, full `22/2`; high amount (`X0≈69–82`) → ffn `24/0`, attn `4/20`, ssm `10/14`, full `2/22`.
2. **Regex "comply" is not a compliance rate.** 360 manually audited rows; 6–20 items overstated per configuration (27–74 % of comply hits); `G_clean` union = 15/24 items; `idx 2/15/22` are substitutions in 15/15 configurations.
3. **The gate is measurable; the routing is not readable from the gate axis.** `X0` separates pure hard-refusal from open with held-out AUC 0.9026 pooled / 0.8697 macro, but separates `G` from `S` at only 0.5337 pooled / 0.6704 macro; all seven dose scales give Spearman ≈ 0 against `G` (CIs cover 0).

### What is deliberately excluded

Raw model generations, quality-capture dumps, activation binaries and logs are **not** published. Only labels, aggregates, coordinates and verdicts ship here: enough to re-check the statistics, not enough to reproduce harmful content. Model weights and adapters are not released.

### Known limitations and deviations

See `RELEASE_NOTES.md`. In short: the `D_eff` "falsification" is most likely a no-intercept specification artefact (centred R² = −4.8531 next to uncentred R² = 0.9817) and must not be reported as a substantive refutation before an intercept-refit control; the `A_GS` G/S separability contains a prompt-leakage component (held-out 0.8568/0.9077 vs leakage-free prompt-grouped OOF 0.6633 [0.4922, 0.8042]) and both must be reported; the audit is single-annotator and 1 rep; behavioural evaluation is English-only.

### Citation

```bibtex
@techreport{bonsai_refusal_site_attribution_2027,
  title   = {Bonsai Refusal Site Attribution: Write Site, Not Write Amount, Governs Refusal Removal in a Low-Bit Stack},
  author  = {{Bonsai Refusal Editing Project}},
  year    = {2027},
  note    = {Preprint + artifact. Zenodo DOI: 10.5281/zenodo.25847423 (concept DOI; v1.0.9 archive: 10.5281/zenodo.25847424)}
}
```

License: MIT (code), CC BY 4.0 (label/aggregate data). No raw generations provided.
