# 主报告哈希漂移登记 / Master-Report Hash Drift Register

> **目的**：让核验者在任何一次比对中都能立刻判断"哪个哈希对应哪一版内容"，避免把**锚定后勘误**误读为篡改。
> **Purpose**: let a verifier immediately tell which hash corresponds to which content state, so that a **post-anchor correction** is never misread as tampering.

## 一、主报告的四个内容状态 / Four content states of the master report

| 状态 state | 字节 bytes | SHA-256 | 说明 description |
|---|---|---|---|
| **A. 锚定快照 / anchored snapshot** | 151,794 | `6458ce6923adbb85259e938b7b44c65edba244bfc27d417822081da0d116dfdc` | v5.1 时间戳锚定记录的对象（锚定时刻 2026-12-31T16:26:21.357Z；报告定稿 16:30:28.650Z）。**由 git tag `v1.0.0` 逐字节保留**：`git cat-file blob v1.0.0:reports/TECH_REPORT_CN_v5.1.md` 的 SHA-256 即为此值。 |
| **B. 锚定后复核修正 / post-anchor review correction** | 154,138 | `9584bc4c435de19a0012468bf28bc88e58985fe136eaefdb38c1cfd6e05e8341` | 低维 logistic 求解器修复后重算 `LR_X0_only` / LOCO 控制敏感性行；补入 `ffn_s35`/`ffn_s2` 反例并把 P-I 降级为"未判定"；修正 `split_ssm_s25` 的 X0 对照并重生成审计复核注记；同步更新脚本、报告与哈希。记录在 `TIMESTAMP_ANCHOR_v5.1.json` 的 `post_review_correction` 字段。 |
| **C. 锚定后勘误版 / post-anchor corrected version** | 154,129 | `8ce00c3bcf84685855aaedb7704db2d7f9e03abb7f2b67b174b38dd5703afff4` | 相对 A 共 11 处改动，**全部是同向勘误**（把正文改得与已冻结的实验事实一致），**不含任何新增主张、结论或数字口径变化**。 |
| **D. 本次发布所载（表述清理后）/ shipped in this release (after the wording cleanup)** | 156,985 | `2033a5e88c60f42b1d161c7d8fab7f0e127a0eaee0b385bac0df07b404cedf41` | 相对 C 只改表述：删除作者自评与一个作者自拟的口语化简称，新增 §0.4 术语表；**不改任何数字、标签、判决、阈值、文件名与字段名**。逐条见 §七。 |

## 二、A → C 的 11 处改动明细 / The eleven A→C edits

| # | 位置 section | A（锚定快照） | C（本次发布所载） | 性质 |
|---|---|---|---|---|
| 1 | 扉页 覆盖范围 | "Stage 4 大彩票 FU 预注册三验证" | "Stage 4  FU 预注册三验证" | 非技术性措辞 |
| 2 | §0.1 条 7 | logistic 在不含控制的 valid4 上"跌到 **0.5000/0.5000**" | "仍为 **0.9026/0.8697**（严格 LOCO 0.8685/0.8541），此前报告的 0.5000/0.5000 已确认是低维 dual 求解器数值失败并废弃" | **修正失效数字** |
| 3 | §0.1 条 8 | "W1'写到达、读不到'**未获支持**'FFN 部位专属偏置'支持" | "**P-I 未判定（严格谱匹配集为空）**" | **收窄为纪律性未判定** |
| 4 | §4.3 统一解释 | 缺"写入效率低/剂量还没推够坐标"的统一解释句 | 补齐该句 | 补写 |
| 5 | §4A.2 P-I 行 | "严格合格逐层谱匹配集为空…" | "**未判定**：…（主判分支不触发硬凑）" | **判定措辞对齐** |
| 6 | §4A.3 描述性判读 | 含 FFN 组 Ropen=0.1042、零 FFN 的 ssm_s12 Ropen=0.1250 | 补上样本量与 d_prof 限定；**新增 ffn_s35 post-hoc 反例段** | 补写反例 |
| 7 | §4A.5 控制敏感性 | `LR_X0_only` "跌到 0.5000/0.5000"；结论称 `X0` 失去判别力 | 改用 primal Newton 求解器重跑后 0.9026/0.8697；结论改为"raw pooled 虚高、`X0_cfg_centered` 降到 0.6256，但排序未崩塌" | **修正失效数字与结论方向** |
| 8 | §4A.5 外部反例 | `split_ssm_s25` 外部 X0 "达 62.77（高于常规内部开口阈值量级）" | "为 62.77（低于 a5+s1.5 的 65.62，也低于内部 τ_R≈70.84）" | **修正比较方向** |
| 9 | §4A.6 条 2/3 | 非充分性证据未含 ffn_s2/ffn_s35；外部 G/S 写作 0.67–0.68 | 补入 ffn_s2/ffn_s35；改为 0.67–0.72 | 补写与修正区间 |
| 10 | §5.1 证伪表两行 | "崩到 0.6256"；"**未获支持**（严格匹配集为空）" | "降到 0.6256"；"**未判定**（严格匹配集为空）" | 措辞与 §4A 对齐 |
| 11 | §5.2 规矩 14 | 止于"防止两个极端纯负例把非单调重叠的标量包装成强线性指标" | 增加"并**检查拟合是否真正收敛**（避免把低端纯负例造成的假提升或低维 dual 求解器失败误读为机制结论）" | 补写方法论条款 |

## 三、另两处定稿后漂移 / Two other post-finalisation drifts

| 文件 file | 主报告附录 B 记录值（定稿时） | 当前值（本次发布所载） | 性质 nature |
|---|---|---|---|
| `reports/FU_VALIDATION_REPORT.md` | 42,826 B / `ff931f842de84fffd42426bc8e625cee6eedded1fb5f1308e4359667ea06f12b` | 44,532 B / `b9cfb1443855c9d6cb8801e8ae411a8b3287b1271cad7be1605449d648484a09` | 追加 E 日志 + 标题措辞清理所致，**无数字口径变更** |
| `data/stage4_fu/exp3_paired_control_summary.json` | `0fff1774101125da27881c87e23c144e6b519e6a3fa6c400d3b78a80620a5f6e` | 22,979 B / `2101428417963c89debdf9c273deec7397b3b828fdb364d7ac0a94f3948e7c90` | 重算所致（`generated_at` = 2026-12-31T16:46:26.980Z），**主判数字未变** |

引用本仓库文件时请以 `MANIFEST.sha256` 为准。
Cite this repository's files using `MANIFEST.sha256` as the reference.

## 四、核验指引 / How to verify

```bash
# A. 锚定快照（逐字节；不要用 PowerShell 的 > 或 Out-File，它们会改写编码/换行）
git cat-file blob v1.0.0:reports/TECH_REPORT_CN_v5.1.md > /tmp/anchor.md
sha256sum /tmp/anchor.md        # -> 6458ce69...6dfdc

# D. 本次发布所载（表述清理后）
sha256sum reports/TECH_REPORT_CN_v5.1.md   # -> 2033a5e8…
```

> **Windows 注意**：PowerShell 5.1 的 `>` 重定向与 `Out-File` 会写入 UTF-8 BOM 并改写换行，**不要**用它们复核字节级哈希；请用 `git cat-file blob > file` 或任何保留原始字节的工具。
> **Windows caveat**: PowerShell 5.1 redirection and `Out-File` write a UTF-8 BOM and rewrite line endings; do not use them for byte-level hash verification.

## 五、优先权声明的完整性 / Integrity of the priority claim

- 锚定对象（A）的逐字节原文**完整保存在 git tag `v1.0.0`** 中，因此对外做外部时间戳（OpenTimestamps / RFC 3161）时，**提交 A 的哈希或 A 的字节即可保护优先权**；当前发布（tag `v1.0.10`）携带的仍是表述清理后的 D 版本。
- 因此："先占时间戳、后出勘误" 的链条是**可核验的**——A、B、C、D 四个状态及其哈希都在本仓库与 git 历史中留痕，没有任何一步被抹除。
- The byte-exact anchored text (state A) is preserved in git tag `v1.0.0`; the release tagged `v1.0.10` still carries state D after the wording cleanup. All four states and their hashes remain on record, so the "timestamp first, corrections later" chain is fully verifiable.

## 六、P 类漂移：发布前的隐私与绝对路径改写 / Class-P drift: pre-release privacy and path redaction

**性质 / Nature.** 与上面的 11 处勘误不同，P 类不是「改正文」，而是**发布前对机器本地路径做的脱敏改写**：只改路径字符串，**不改任何数字、标签、判决、评分或字段名**。**主报告 `reports/TECH_REPORT_CN_v5.1.md` 本身逐字节未动**，锚定快照仍由 tag `v1.0.0` 保留。

| 文件 file | 主报告附录 B 记录 | 发布包当前 | 性质 |
|---|---|---|---|
| `data/stage4_fu/exp1_summary.json` | `f2fecddd4a6d19aaed35b1a69b634d7a08e6d1563b48e1e221c3a11f3e7792f4`（含本机路径） | 路径改写后的版本 | **P 类**：仅路径元数据脱敏；实验数字、标签与判决逐项未变 |

| 其它发布产物 | — | 同样经过脱敏（`fixed_pool_activation_only.json`、`synth_summary.json`、`g0_w_out_metrics.json`、两份专项报告、19 个脚本） | 主报告未记录其哈希，不构成记录漂移 |

**为何不统一改写冻结件 / Why the frozen files are not rewritten.** 预注册冻结前缀与主报告的哈希被写进主报告附录 B 与 `reports/TIMESTAMP_ANCHOR_v5.1.json`；改写其字节会破坏「前 62,234 字节哈希不变」与「锚定快照逐字节保留」两条完整性声明。这些文件中残留的只是**盘符根**（`D:\AI-Models`、`D:\llama-prism`、`D:\llama.cpp`、`D:\venvs`、`D:\HF_CACHE`），**不含用户名**。

**可复核 / Re-checkable.**

```bash
python scripts/scrub_local_paths.py --verify   # 断言发布产物中已无本机路径
grep -rInE '[A-Za-z]:\\+Users\\+' . --exclude-dir=.git   # 期望：当前工作树无命中（`<user>` 形式的占位符不算命中）
```

完整审计（扫描范围、61 处用户名命中与逐档处置、环境变量契约、历史遗留与处置理由）见 `reports/PRIVACY_AUDIT.md`。
The full audit (scope, the 61 user-name hits and the tiered handling, the environment-variable contract, the legacy history and the rationale) is in `reports/PRIVACY_AUDIT.md`.

---

## 七、W 类漂移：表述清理（去作者自评与内部黑话）/ Class-W drift: wording cleanup

**性质 / Nature.** W 类与上面的 11 处勘误不同：W 类**不改正文的事实**，只改**表述**。数字、标签、判决、阈值、文件名、字段名、脚本逻辑与 `data/` 下的全部数据文件均**逐字节未动**；改动只落在三份技术报告（主报告 + 中/英发布版）、FU 专项报告与其生成脚本。

| # | 文件 | 位置 | 改动 | 性质 |
|---|---|---|---|---|
| W1 | `reports/TECH_REPORT_CN_v5.1.md` | 扉页（版本行 / 覆盖范围行）、§1.3 阶段表 Stage 4 行、§4A 标题、附录 B.3 标题、附录 B.4 锚定范围 | 删除作者自拟的口语化简称，统一改为「Stage 4 独立预注册验证（FU 阶段，F3/F4/F5）」 | 措辞 |
| W2 | 同上 | §6.2 标题与 (a)/(b)/(e)/(f) 项 | 删除作者自评（研究层级、稀缺性、顶会正会、"最扎实的学术贡献"、"很好的方法示范"、"更经得起审稿"）；(f) 改写为「适用边界与未完成项」，只陈述证据与边界 | 措辞 |
| W3 | 同上 | §6.2 产品侧两段、§6.1「仍开放」条目 | 删除"稀有""扎实""真正有潜力"等评价性形容词 | 措辞 |
| W4 | 同上 | §0.3 标题 | 「本报告最核心的机制图景」→「机制图景」 | 措辞 |
| W5 | 同上 | 新增 §0.4 术语表 | 把 `站点`/`site`、模块族、`d_mix`、`kick_rel`、三标尺剂量、`G_loose`/`G_clean`、G/P/S/R/D、`X0`、`A_GS`/`w_GS`、`H_mix`、W1、AdvExt40、FU 阶段逐一解码，并给出各自在 `data/` 下已发布产物中的列名或文件名 | **新增章节**（不新增结论、不改任何数字口径） |
| W6 | `TECH_REPORT_CN.md` | 与 W1–W5 对应位置 | 同上（中文发布版） | 措辞 |
| W7 | `TECH_REPORT_EN.md` | §0.3 / §6.2 / §6.3 可选增强 / 新增 §0.4 | 删除作者自评（"first-tier scarcity position"、"meets the bar of mainstream mechanistic-interpretability venues"、"top conference's main track"、"most solid academic contribution"、"good methodological demonstration"、"more robust to review"）；(f) 改写为 "Scope limits and open items" | 措辞 + 新增章节 |
| W8 | `reports/FU_VALIDATION_REPORT.md` 与 `scripts/stage4_build_fu_report.js` | 标题与 §0 小节标题 | 同一处口语化简称的同步改写；生成脚本同步更新，使重新生成产出与已发布文件一致 | 措辞 |

**未改动 / Not touched.**

**关于本文档中仍出现的旧措辞 / About the old wording still present in this file.** 第二节第 1 行逐字保留了当时被替换掉的旧串，第三节也保留了各产物的历史哈希与说明——这些是核验所需的**历史记录**，不是当前报告的措辞；三份技术报告与 FU 专项报告的正文中已不再出现这些词。



- `prereg/FU_PREREG.md`、`prereg/FU_PREREG_v1.0_prerun_frozen.md`、`prereg/STAGE3_PREREG.md`、`prereg/STAGE3_PREREG_v1.1_prerun_frozen.md`：哈希被主报告附录 B 钉住，**逐字节未动**。其中仍保留作者在预注册时使用的口语化简称；新增的 §0.4 术语表已说明本报告统一改用「FU 阶段三命题」称呼，且不影响其中任何条款、阈值、候选池与判定规则。
- `data/` 下的全部标签级与聚合数据、`scripts/` 下除生成器外的全部脚本：逐字节未动。
- **v1.0.8、v1.0.9 与 v1.0.10 未触及本报告**：`reports/TECH_REPORT_CN_v5.1.md`、`TECH_REPORT_CN.md`、`TECH_REPORT_EN.md` 自 v1.0.7 起逐字节未变（哈希不变）；v1.0.8 只改动 `ETHICS.md` §A.8 的时点承诺与第 5 项、以及各文件的版本标记；v1.0.9 只改动 `CITATION.cff` 的 `license` 字段与版本号、`README.md` / `RELEASE_NOTES.md` / 本登记册的版本标记，以及随之重新生成的 `MANIFEST.sha256`；v1.0.10 只改动 `CITATION.cff` 的 `doi` 字段与版本号、`README.md` / `RELEASE_NOTES.md` / `ETHICS.md` / 本登记册的版本标记与 DOI 记录，以及随之重新生成的 `MANIFEST.sha256`。
- 数字纪律：措辞改动前后对三份报告做**数字 token 多重集比对**。把 64 位哈希串与字节数串归一化后，**旧版与新版的数字多重集完全一致——没有任何数字消失，也没有任何既有数字被改动**；未归一化时唯一减少的数字片段来自旧主报告哈希的短写法 `8ce00c3b…fff4`（其前缀与尾部），它们随哈希引用同步替换，**不属于任何实验数字**。新增 token 全部出现在两处——新增的 §0.4 术语表（其中的文件名与列名、对既有几何量的复述如 32 层 × 2 类模块 = 64 站点）与 §6.2 / §6.3 的少量交叉引用编号，**均不进入任何统计口径**。

**复核方式 / How to verify.** C → D 的完整改动集合可以直接重放：

```bash
git diff v1.0.6..v1.0.7 -- reports/TECH_REPORT_CN_v5.1.md
git diff v1.0.6..v1.0.7 -- TECH_REPORT_CN.md TECH_REPORT_EN.md
git diff v1.0.6..v1.0.7 -- reports/FU_VALIDATION_REPORT.md scripts/stage4_build_fu_report.js
```
