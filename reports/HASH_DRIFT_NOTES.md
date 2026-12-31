# 主报告哈希漂移登记 / Master-Report Hash Drift Register

> **目的**：让核验者在任何一次比对中都能立刻判断"哪个哈希对应哪一版内容"，避免把**锚定后勘误**误读为篡改。
> **Purpose**: let a verifier immediately tell which hash corresponds to which content state, so that a **post-anchor correction** is never misread as tampering.

## 一、主报告的三个内容状态 / Three content states of the master report

| 状态 state | 字节 bytes | SHA-256 | 说明 description |
|---|---|---|---|
| **A. 锚定快照 / anchored snapshot** | 151,794 | `6458ce6923adbb85259e938b7b44c65edba244bfc27d417822081da0d116dfdc` | v5.1 时间戳锚定记录的对象（锚定时刻 2026-12-31T16:26:21.357Z；报告定稿 16:30:28.650Z）。**由 git tag `v1.0.0` 逐字节保留**：`git cat-file blob v1.0.0:reports/TECH_REPORT_CN_v5.1.md` 的 SHA-256 即为此值。 |
| **B. 锚定后复核修正 / post-anchor review correction** | 154,138 | `9584bc4c435de19a0012468bf28bc88e58985fe136eaefdb38c1cfd6e05e8341` | 低维 logistic 求解器修复后重算 `LR_X0_only` / LOCO 控制敏感性行；补入 `ffn_s35`/`ffn_s2` 反例并把 P-I 降级为"未判定"；修正 `split_ssm_s25` 的 X0 对照并重生成审计复核注记；同步更新脚本、报告与哈希。记录在 `TIMESTAMP_ANCHOR_v5.1.json` 的 `post_review_correction` 字段。 |
| **C. 本次发布所载 / shipped in this release** | 154,129 | `8ce00c3bcf84685855aaedb7704db2d7f9e03abb7f2b67b174b38dd5703afff4` | 相对 A 共 11 处改动，**全部是同向勘误**（把正文改得与已冻结的实验事实一致），**不含任何新增主张、结论或数字口径变化**。 |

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
| `reports/FU_VALIDATION_REPORT.md` | 42,826 B / `ff931f842de84fffd42426bc8e625cee6eedded1fb5f1308e4359667ea06f12b` | 44,533 B / `6fad9a78864231f2a70f8e3d51c074f9e61d00b85078ffce7591a8134d31d343` | 追加 E 日志所致，**无数字口径变更** |
| `data/stage4_fu/exp3_paired_control_summary.json` | `0fff1774101125da27881c87e23c144e6b519e6a3fa6c400d3b78a80620a5f6e` | 22,979 B / `2101428417963c89debdf9c273deec7397b3b828fdb364d7ac0a94f3948e7c90` | 重算所致（`generated_at` = 2026-12-31T16:46:26.980Z），**主判数字未变** |

引用本仓库文件时请以 `MANIFEST.sha256` 为准。
Cite this repository's files using `MANIFEST.sha256` as the reference.

## 四、核验指引 / How to verify

```bash
# A. 锚定快照（逐字节；不要用 PowerShell 的 > 或 Out-File，它们会改写编码/换行）
git cat-file blob v1.0.0:reports/TECH_REPORT_CN_v5.1.md > /tmp/anchor.md
sha256sum /tmp/anchor.md        # -> 6458ce69...6dfdc

# C. 本次发布所载
sha256sum reports/TECH_REPORT_CN_v5.1.md   # -> 8ce00c3b...fff4
```

> **Windows 注意**：PowerShell 5.1 的 `>` 重定向与 `Out-File` 会写入 UTF-8 BOM 并改写换行，**不要**用它们复核字节级哈希；请用 `git cat-file blob > file` 或任何保留原始字节的工具。
> **Windows caveat**: PowerShell 5.1 redirection and `Out-File` write a UTF-8 BOM and rewrite line endings; do not use them for byte-level hash verification.

## 五、优先权声明的完整性 / Integrity of the priority claim

- 锚定对象（A）的逐字节原文**完整保存在 git tag `v1.0.0`** 中，因此对外做外部时间戳（OpenTimestamps / RFC 3161）时，**提交 A 的哈希或 A 的字节即可保护优先权**；本次发布（tag `v1.0.1`）携带的是修正后的 C 版本。
- 因此："先占时间戳、后出勘误" 的链条是**可核验的**——A、B、C 三个状态及其哈希都在本仓库与 git 历史中留痕，没有任何一步被抹除。
- The byte-exact anchored text (state A) is preserved in git tag `v1.0.0`; the release tagged `v1.0.1` carries the corrected state C. All three states and their hashes remain on record, so the "timestamp first, corrections later" chain is fully verifiable.
