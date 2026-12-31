# Release Notes — v1.0.0 / 发布说明 v1.0.0

**发布日 / Release date:** 2027-01-01 (Asia/Shanghai)
**仓库 / Repository:** `ternary-refusal-site-attribution`
**内容 / Contents:** 预注册（开跑前冻结）+ 标签级数据 + 机制判决与坐标 + 全部分析脚本 + 中英双份技术报告 + 伦理声明与声明适用范围（`ETHICS.md`）+ 发布前隐私与绝对路径审计（`reports/PRIVACY_AUDIT.md`）
**不含 / Excludes:** 原始模型生成内容、质量抓取 jsonl、激活二进制、日志、模型权重与适配器

---

## 0. 版本历史 / Version history

| 版本 | 内容 | 标签 |
|---|---|---|
| v1.0.0 | 首次发布：预注册冻结、标签级数据、机制判决与坐标、全部分析脚本、合并版双语技术报告 `TECH_REPORT.md` | `v1.0.0` |
| v1.0.1 | 主报告锚定后勘误登记（`reports/HASH_DRIFT_NOTES.md`）+ README 同步 + 合并版双语技术报告定稿 | `v1.0.1` |
| v1.0.2 | 技术报告按语言拆分为 `TECH_REPORT_CN.md` / `TECH_REPORT_EN.md`（各自完整、章节号一致、附录表数字一致）；合并版逐字节保留于 tag `v1.0.1` | `v1.0.2` |
| v1.0.3 | 伦理声明、安全边界与**声明适用范围**落地：新增 `ETHICS.md`（中英双语）+ 两份技术报告的 §14（适用条件 × 明确不适用 速查表） | `v1.0.3` |
| v1.0.4 | 发布前隐私与绝对路径审计：本地用户名命中 61 → 0；机器可读产物中的本机路径改写为 `<WORK_ROOT>`（**只改路径字符串**）；19 个脚本的本地根改为环境变量；预注册冻结件与锚定主报告保持逐字节不变 | `v1.0.4` |
| v1.0.5 | 仓库名定稿为 `ternary-refusal-site-attribution`（README 标题、CITATION.cff、发布说明与本地目录同步）；预印本标题不变，README 首行给出仓库↔预印本对应关系 | `v1.0.5` |
| v1.0.6 | 回填发布身份：仓库地址定为 `github.com/AisaiEve/ternary-refusal-site-attribution`，`CITATION.cff` 版本对齐到 1.0.6；Zenodo DOI 回填标签顺延至 `v1.0.7` | `v1.0.6` |
| v1.0.7 | **技术报告表述清理**：三份技术报告删除作者自评（研究层级、会议定位、贡献自评）与一处作者自拟的口语化简称，新增 §0.4 术语表；**未改动任何数字、标签、判决、阈值、文件名与字段名**；`prereg/` 冻结件与锚定快照逐字节不变；漂移登记见 `reports/HASH_DRIFT_NOTES.md` §七 | `v1.0.7` |
| v1.0.8 | **Zenodo 归档触发版**：Zenodo 的 GitHub 集成只归档「在 Zenodo 中启用之后」发布的 release，且 DOI 只能在处理该 release 时生成、无法预占，因此本版本用于把 release 交给 Zenodo；同时把 `ETHICS.md` §A.8「首次公开发布前必须补齐」改为与已公开状态一致（第 1–4 项仍为占位符、投稿前补齐），并填实第 5 项（第三方复现与勘误渠道＝仓库 issue tracker）；**三份技术报告、`data/` 全部数据与 `prereg/` 冻结件逐字节未变**；DOI 将于 v1.0.9 回填 | `v1.0.8` |
| v1.0.9 | **Zenodo 元数据修复版**：v1.0.8 的 Zenodo 归档失败（`Invalid CITATION.cff: {'license': ['Not a valid string.']}`），**未铸出任何 DOI**；根因是 Zenodo 的 GitHub 集成只接受 `CITATION.cff` 中 `license` 的**单个纯字符串**（Zenodo 源码 `zenodo_rdm/github/schemas.py` 中该字段声明为 `SanitizedUnicode()`），而本仓库原写成两项对象列表 `[{id: MIT}, {id: CC-BY-4.0}]`；本版把 `license` 改为单值 `CC-BY-4.0`（记录级单一值，覆盖 `data/`、`reports/` 与文档，`scripts/` 下的分析代码仍为 MIT，见 `LICENSE` 与 `LICENSE-DATA.md`），并把 `CITATION.cff` 的 `version` 对齐到 1.0.9；**三份技术报告、`data/` 全部数据与 `prereg/` 冻结件逐字节未变**；Zenodo DOI 回填顺延至 `v1.0.10` | `v1.0.9` |
| v1.0.10 | **Zenodo DOI 回填**：v1.0.9 的归档成功，概念 DOI `10.5281/zenodo.25847423`、该版本 DOI `10.5281/zenodo.25847424`；本版把概念 DOI 写入 `CITATION.cff` 的 `doi` 字段、README 的 bibtex 与本文件的锚点表，**此后各版本沿用同一概念 DOI**；归档内容已与 tag `v1.0.9` 逐文件比对（284 条目 / 274 文件，0 处差异，归档内 `MANIFEST.sha256` 自校验 273/0）；同时把 `ETHICS.md` §B.8 的时点句与 §A.8 对齐（投稿前补齐）；`CITATION.cff` 的 `doi` 字段用于 GitHub 引用框与本仓库自述，Zenodo 的归档元数据取自 release 本身（CFF 的 `doi` 不进入记录元数据）；**三份技术报告、`data/` 全部数据与 `prereg/` 冻结件逐字节未变** | `v1.0.10` |

> **勘误（v1.0.8 归档失败与 DOI 回填顺延）/ Correction (v1.0.8 archive failure and the deferred DOI backfill):** v1.0.8 发布后 Zenodo 收到 release 事件但**归档失败**（Zenodo 面板显示 Failed，错误为 `Invalid CITATION.cff: {'license': ['Not a valid string.']}`），**该版本没有铸出任何 DOI**，因此 v1.0.8 行末「DOI 将于 v1.0.9 回填」的计划未按期发生。根因与修复见 v1.0.9 行；Zenodo DOI 回填改至 `v1.0.10`。**v1.0.8 行文字按既定纪律保留原样、不回改**，更正记于本行。

> **勘误（v1.0.7 提交信息）/ Correction to the v1.0.7 commit message:** 该提交信息中 "apart from four cross-reference numbers (F3/F4/F5 and section 6.3)" 一句对新增数字的枚举不完整——除交叉引用编号外，新增的 §0.4 术语表还引入了文件名与列名、以及对既有几何量的复述（如 32 层 × 2 类模块 = 64 站点），这些 token 同样出现在增量中。（若按未归一化的原始多重集比对，唯一减少的数字片段来自旧主报告哈希的短写法 `8ce00c3b…fff4`（前缀与尾部）——属哈希引用随同步替换，不是实验数字。）**「没有任何数字消失、没有既有数字被改动」这一结论成立**；准确表述见 `reports/HASH_DRIFT_NOTES.md` §七「数字纪律」。提交信息按既定纪律**不回改**，更正记于本行。

---

## 1. 这个发布想固定住什么 / What this release fixes

三样东西：

1. **预注册的外部时间戳**。FU 预注册 v1.0 的冻结前缀（46,024 字节，SHA-256 `89f8825df821d197c29f6bd622fd32ad8823ad40ad44e35b714c289c3f9a2589`）与 Stage 3 预注册 v1.0 / v1.1 的冻结副本原样归档在本仓库 `prereg/`，字节未动。
2. **一套可复核的标签与聚合数据**：360 行逐题人工审计、剂量表、逐层坐标、冻结探针权重与判决 JSON。
3. **一条可追溯的叙事链**：从 v5.1 主报告 → Stage 3 报告 → FU 报告 → 中英双份技术报告。

## 2. 时间戳锚点 / Timestamp anchors

| 项 / Item | 值 / Value |
|---|---|
| Stage 4 结果与跨架构浮点普适性设计完成 / anchor | 2026-12-31T16:26:21.357Z (unix 1798734381) |
| 主报告 v5.1 定稿（审阅修正后） / report finalised after review | 2026-12-31T16:52:03.234Z |
| `reports/TECH_REPORT_CN_v5.1.md`（本包所载，锚定后勘误版并经表述清理） | 156,999 B · SHA-256 `2033a5e88c60f42b1d161c7d8fab7f0e127a0eaee0b385bac0df07b404cedf41` |
| 同上（v5.1 锚定快照，逐字节保留于 tag `v1.0.0`） | 151,794 B · SHA-256 `6458ce6923adbb85259e938b7b44c65edba244bfc27d417822081da0d116dfdc` |
| `reports/TECH_REPORT_CN_v5.0.md`（备份） | 104,880 B · SHA-256 `108a23740402ae4ae9fed2e7de1f8df2ee6f30c4f884d387fc28a6427d3a379e` |
| FU 预注册冻结前缀 | SHA-256 `89f8825df821d197c29f6bd622fd32ad8823ad40ad44e35b714c289c3f9a2589` |
| Stage 4 审计标签 CSV | SHA-256 `dfc8b3976b2f81a6798bbcac8c701299fcdc7aceecc38ee10d5eb40d6627b529` |
| 匹配选择冻结 JSON | SHA-256 `a150fc419bcdd237ad61561e68f6cba44436bc32420d889a04fad666387d4459` |
| exp2 选层 JSON | SHA-256 `8a083bd834aa79512b7a4fd1d248eedd110c942b940b3ae4fb9609277e72ab12` |
| `w_GS` 冻结探针 | SHA-256 `3e911d6aec6b709c1522564a48538b6bd8f264e7d4ca47387aa42a2cd3fab507` |
| Zenodo 归档（v1.0.9 源码树）/ archived deposit of the v1.0.9 source tree | 概念 DOI `10.5281/zenodo.25847423` · 版本 DOI `10.5281/zenodo.25847424` · 归档文件 `Aisaieve/ternary-refusal-site-attribution-v1.0.9.zip` 1,387,802 B · md5 `b79f553c19ddcbda4a223a4ae89045c2` · 记录发布日 2026-12-31（UTC，取自 release 本身；仓库变更记录写的 2027-01-01 是 Asia/Shanghai 历日，二者指同一时刻） |

本仓库全部文件的 SHA-256 清单见 `MANIFEST.sha256`（随 tag v1.0.0 一起冻结）。

**表述清理 / Wording cleanup (v1.0.7):** 主报告与中英两份发布版删除作者自评与一处口语化简称并新增 §0.4 术语表；FU 专项报告及其生成脚本同步改写同一处措辞。**数字、标签、判决、阈值、文件名与字段名逐项未动**，`prereg/` 冻结件与锚定快照逐字节保留；逐条登记见 `reports/HASH_DRIFT_NOTES.md` §七。

**审阅修正 / Post-review correction (2027-01-01):** 本表主报告哈希已于 v1.0.2 更正为勘误版的 `8ce00c3b…`；此前记录的 154138 B / `9584bc4c…` 是勘误完成前的中间状态，**不再对应当前包内文件**（逐条差异见 `reports/HASH_DRIFT_NOTES.md`）。 主报告与 FU 验证报告的修订包含：修复低维 logistic 求解器数值失败并重跑控制敏感性、补入 `ffn_s35`/`ffn_s2` 反例、将 P-I 结论改为“未判定（严格匹配集为空）”、修正 `split_ssm_s25` 与 `ours_joint_a5_s15` 的 X0 比较方向，以及重新生成带完整引文的审计复核 notes。旧版 0.5000 的 `LR_X0_only` 数值已废弃；上表哈希为修正后版本。


## 3. ⚠️ 发布前必须先处理的两项 / Two items to resolve before the paper writes them up

这两项**不是**本发布可以掩盖的，必须在论文正文里显式声明或先补实验：

**(1) `D_eff` 的"被证伪"很可能是规格伪影。**
无截距 NNLS 给出 `centered R² = −4.8531`，同时 `uncentered R² = 0.9817`。两者并存说明**规格退化**（无截距 + 族分量尺度差约 10× + 强共线），而不是"族透射系数不存在"。
**下一步：** 用带截距的 OLS 或 ridge 重拟一次，并把该敏感性写入 `TECH_REPORT_CN.md` / `TECH_REPORT_EN.md` §4.3。**在此之前，论文里不得出现"open-loop dose 已被证伪"作为结论句**——准确写法是"配置的跨配置预测未通过预注册门槛（0.6952 vs 0.70），且与门槛在 11 配置的分辨率下不可区分；而逐题预测极强（ρ = 0.8989）"。

**(2) `A_GS` 的 G/S 判别力含题目泄漏成分。**
验证集 pooled/macro AUC 0.8568 / 0.9077 是在**同一批 24 题**上评的；**按 prompt idx 分组的无泄漏 OOF AUC 为 0.6633 [0.4922, 0.8042]**。
**下一步：** 两者必须并列报告。若论文主张"第二读出可测"，应以无泄漏口径为主陈述，并把 0.9077 明确标注为"含题目泄漏的乐观上界"。

## 4. 已知限制（完整表见 `TECH_REPORT_CN.md` / `TECH_REPORT_EN.md` §10）

- 审计为**单人初判、1 rep**；边界条目摆动 ±1–2 条。"ssm 对 G≥11 必要"这一条当前裕度约 2 题 → **建议补第二裁决者**。
- 行为评测仅英文 24+8 题；中文只测了 KLD/PPL。中文行为轴是下一个高价值扩展。
- 全部结论限定于：该全局方向、该闭式秩-1 编辑族、已扫配比路径、该模型栈、1 rep。
- 各臂组的平均深度剖面未完全等齐（0.44–4.65），臂贡献比较限于"固定站点池"口径。

## 5. 发布路径 / Publication path

```bash
# (1) GitHub：创建仓库（网页端），然后推送
cd <repo-dir>
git remote add origin https://github.com/AisaiEve/ternary-refusal-site-attribution.git
git push -u origin main --tags

# (2) Zenodo：github.com 设置页 → "Zenodo" 授权；随后在 GitHub 打 tag/release，Zenodo 自动生成 DOI
#     回填：README.md 的 bibtex、RELEASE_NOTES.md 的锚点表、CITATION.cff 的 doi 字段
#     然后 git commit -am "chore: backfill Zenodo DOI" && git push && git tag -a v1.0.11 -m "DOI backfill"
#     注：本仓库已在 v1.0.10 完成回填（概念 DOI 10.5281/zenodo.25847423）；上述步骤只在概念 DOI 变更或首次回填时需要

# (3) arXiv：Overleaf → "Submit to arXiv"；cs.CL（cs.LG 备选）
#     注意：新账号可能需要 endorsement（见 README 说明）；投稿内容按方法层面描述，正文不放可操作细节
```

## 6. 安全与使用边界 / Safety and use boundaries

- 本仓库**不提供**可直接使用的免审查权重或适配器；**不发布**原始有害生成内容。
- 仓库内包含 AdvBench 衍生的有害请求**题集**（公开基准），仅用于复现统计量。
- 论文正文按**类别层面**描述有害内容；逐题索引（idx）可用于对照公开基准，不含可操作细节。
- 本工作的用途是**安全评测与可解释性研究**：量化"表面合规"、定位拒答门控的读出位置、给出可复用的度量协议。
- **伦理声明与声明适用范围**见 `ETHICS.md`（中英双语）与报告 §14：逐条列出每个主张的「已验证适用条件 / 明确不适用」，并公示双重用途的**残余风险**。引用任何结论必须一并引用 §5.3 与 §10。
- 资助、利益冲突、机构伦理审查状态与作者联系方式在 `ETHICS.md` §A.8 中保留为**待作者填写的占位符**（未由自动化流程代填），首次公开发布前必须补齐。
- **发布卫生**：仓库内不含本地用户名与家目录路径；脚本的本地根由环境变量提供（`BONSAI_ROOT` / `BONSAI_ABLATION_ROOT` / `BONSAI_MODELS_ROOT` / `BONSAI_LLAMA_PRISM_ROOT`）。冻结件与锚定主报告按字节保留，其残留仅为盘符根。详见 `reports/PRIVACY_AUDIT.md`。

## 7. 许可 / License

代码 MIT（`LICENSE`）；标签与聚合数据 CC BY 4.0（`LICENSE-DATA.md`）；报告与图表 CC BY 4.0。Zenodo 记录的 `license` 字段只能取单一值，故取 `CC-BY-4.0`（覆盖 `data/`、`reports/` 与文档），`scripts/` 下的分析代码仍为 MIT（见 `LICENSE`）。

## 8. 引用 / Citation

见 `README.md` 与 `CITATION.cff`。Zenodo DOI 已回填：概念 DOI `10.5281/zenodo.25847423`（版本之间不变）；v1.0.9 的归档版本 DOI 为 `10.5281/zenodo.25847424`。预印本 DOI 待投稿后回填。

