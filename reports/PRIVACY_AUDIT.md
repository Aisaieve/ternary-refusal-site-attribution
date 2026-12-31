# 发布前隐私与绝对路径审计 / Pre-release privacy and absolute-path audit

> **结论 / Bottom line.** 本仓库在 v1.0.4 完成了一次全量扫描：**本地用户名的出现次数由 61 降为 0**；机器本地盘符路径由 130 处降为 28 处，且剩余部分**全部位于按字节冻结的预注册快照与时间戳锚定的主报告中**（只含盘符根，不含用户名），并在此登记为**有意的例外**。仓库**未配置任何远程**，从未推送，内容尚未离开本机。

---

## A. 中文版

### A.1 扫描范围与方法

| 项 | 内容 |
|---|---|
| 扫描对象 | v1.0.3 时的全部 272 个 tracked 文件（文本类；二进制与图文件按扩展名排除） |
| 模式 | Windows 绝对路径（单反斜杠与双反斜杠两种形态）、正斜杠绝对路径、Unix 家目录/根目录路径、邮件地址、中国大陆手机号、IPv4 地址、常见密钥令牌（`sk-`/`hf_`/`ghp_`/`gho_`/`github_pat_`/`AKIA`/`xox*`）、机器 GUID、机器名样式（`DESKTOP-`/`LAPTOP-`/`PC-XXXXX`）、作者姓名 token |
| 复核方式 | 每个命中逐条人工判读，区分「个人标识」「机器布局」「良性」（如 `127.0.0.1`、`https://`、XML 命名空间 URL） |
| 可复核性 | 改写由仓库内 `scripts/scrub_local_paths.py` 执行，`--verify` 模式可随时断言产物中不再有本机路径 |

### A.2 扫描发现

| 类别 | 命中 | 处置 |
|---|---|---|
| **本地用户名**（`C:\Users\<user>\...`） | **61 处 / 10 个文件** | 全部改写 → **0 处** |
| **机器本地盘符路径**（`D:\...`） | 130 处 / 28 个文件 | 28 处保留（见 A.4 例外），其余全部可移植化 |
| 邮件地址 | 0 | — |
| 手机号 | 0 | — |
| 密钥/令牌 | 0 | — |
| 非回环 IP | 0（仅 `127.0.0.1`） | 良性 |
| 机器 GUID / 机器名 | 0 | — |
| git 提交身份 | `Bonsai Refusal Editing Project` / `noreply@users.noreply.github.com` | 项目化名，非个人邮箱，保留 |
| `CITATION.cff` 作者 | `Bonsai Refusal Editing Project` | 同上 |
| 远程仓库 | 未配置（`git remote -v` 为空） | 内容从未离开本机 |

**用户名命中的 10 个文件**：4 个机器可读产物（`data/stage4_fu/exp1_summary.json` 26、`data/stage4_fu/fixed_pool_activation_only.json` 26、`data/stage4_fu/synth_summary.json` 2、`data/stage3/g0_w_out_metrics.json` 1）、2 个专项报告（`reports/FOLLOWUP_REPORT.md`、`reports/STAGE3_REPORT_v5.0.md`）、4 个脚本（`final_patch_report_v5.js`、`splice_main_report_v5.js`、`stage4_run_evals_robust.ps1`、`stage4_server_queue.js`）。

### A.3 已执行的处置（三档）

**第一档 · 去除个人标识（10 个文件，61 处）**

- 机器可读产物内的路径元数据统一改写为 `<WORK_ROOT>` 占位符：**只改路径字符串，不改任何数字、标签、判决、评分或字段名**。改写前后可用 `scripts/scrub_local_paths.py --verify` 复核。
- 两份专项报告的「工作根」行改为 `<WORK_ROOT>`（并注明脱敏）。
- 四个脚本的硬编码工作根改为环境变量。

**第二档 · 可移植化（19 个脚本 + 2 份技术报告）**

脚本中所有本地盘符常量改为从环境变量读取，并在缺失时**显式报错而不是静默回落到某台机器的路径**：

| 环境变量 | 含义 | 取代的原路径 |
|---|---|---|
| `BONSAI_ROOT` | Bonsai 工作根（含 `results/`、`release/`） | `C:\Users\<user>\Documents\AI\Ablation\Bonsai` |
| `BONSAI_ABLATION_ROOT` | 上级工作根（含 `TECH_REPORT_CN.md`、`Bonsai/`） | `C:\Users\<user>\Documents\AI\Ablation` |
| `BONSAI_MODELS_ROOT` | 本地模型目录（GGUF、LoRA、jinja 模板） | `D:\AI-Models` |
| `BONSAI_LLAMA_PRISM_ROOT` | llama-prism 源码检出（`build/bin/llama-server.exe`、`llama-dump-act.exe`） | `D:\llama-prism` |

两份技术报告（`TECH_REPORT_CN.md` / `TECH_REPORT_EN.md`）§6.3 中的字面路径改写为符号根，并就地注明映射关系（见 A.4 表）。

**第三档 · 有意保留的例外（6 个文件，28 处）**

`prereg/STAGE3_PREREG_v1.1_prerun_frozen.md`、`prereg/STAGE3_PREREG_v1.0_backup.md`、`prereg/FU_PREREG_v1.0_prerun_frozen.md`、`prereg/STAGE3_PREREG.md`、`prereg/FU_PREREG.md` 与 `reports/TECH_REPORT_CN_v5.1.md` **保持逐字节不变**。原因：

1. 预注册冻结前缀与主报告的 SHA-256 被记录在主报告附录 B 与 `reports/TIMESTAMP_ANCHOR_v5.1.json` 中；改写这些字节会破坏**「前 62,234 字节哈希不变」「锚定快照逐字节保留」**这两条完整性声明；
2. 锚定快照（151,794 B / `6458ce69…`）由 git tag `v1.0.0` 逐字节保留，本发布包的任何后续改动都不能改变这一点；
3. 这些文件中残留的只是**盘符根**（`D:\AI-Models`、`D:\llama-prism`、`D:\llama.cpp`、`D:\venvs`、`D:\HF_CACHE`），**不含用户名、不含个人数据**，属于可复现性所需的运行环境记录，而非隐私泄漏。

### A.4 符号根与字面路径的映射

| 符号根（发布版用） | 主报告与预注册中的字面路径 |
|---|---|
| `<WORK_ROOT>` | `C:\Users\<user>\Documents\AI\Ablation\Bonsai` |
| `<llama-prism-root>` | `D:\llama-prism` |
| `<llama.cpp-root>` | `D:\llama.cpp` |
| `$BONSAI_MODELS_ROOT` / `<models-root>` | `D:\AI-Models` |
| `$BONSAI_LLAMA_PRISM_ROOT` | `D:\llama-prism` |
| `$BONSAI_ROOT` | `C:\Users\<user>\Documents\AI\Ablation\Bonsai` |
| `$BONSAI_ABLATION_ROOT` | `C:\Users\<user>\Documents\AI\Ablation` |

> 表中的字面路径只含**盘符根与通用用户目录名**，不含任何真实姓名、邮箱或可识别个人的标识；保留它们是为了让「冻结件 ↔ 发布版」的对应关系可被第三方核对。

### A.5 对哈希链的影响（P 类漂移）

路径改写使部分发布产物的字节与主报告附录 B 的记录值不再相同：

| 文件 | 主报告附录 B 记录 | 发布包当前 | 性质 |
|---|---|---|---|
| `data/stage4_fu/exp1_summary.json` | `f2fecddd…`（含本机路径） | 路径改写后的版本 | **P 类**：仅路径元数据脱敏，无数字/标签/判决变化 |
| `reports/FU_VALIDATION_REPORT.md` | 主报告记 42,826 B / `ff931f84…`，包内 44,532 B / `b9cfb144…` | 未改动 | 既有漂移（日志追加 + 标题措辞清理），见 `HASH_DRIFT_NOTES.md` §三与 §七 |
| `data/stage4_fu/exp3_paired_control_summary.json` | 主报告记 `0fff1774…`，包内 `21014284…` | 未改动 | 既有漂移（日志追加），见 `HASH_DRIFT_NOTES.md` |

P 类漂移已按既有体例登记在 `reports/HASH_DRIFT_NOTES.md`；**主报告本身未作任何改动**，锚定快照仍由 tag `v1.0.0` 逐字节保留。

### A.6 历史版本的遗留（须知）

- tag `v1.0.0`–`v1.0.3` 的历史对象中**仍含改写前的字节**（含用户名）。本仓库**尚未推送、无远程**，因此这些内容从未公开。
- **不推荐**重写历史：重写会破坏 `v1.0.0` 的逐字节锚定与全部标签的哈希引用，把「可核验的完整性链」换成「干净但不可锚定的历史」。
- 因此采取的处置是：**当前版本清零 + 历史如实披露**。若第三方仍需完全无痕的历史，正确的做法是从当前 HEAD 另建一个**全新仓库**发布（历史从零开始），而不是改写既有仓库的历史。

### A.7 复核清单

- [x] 用户名命中 61 → 0
- [x] 盘符路径：发布件与可改脚本清零；冻结件保留并登记
- [x] 邮件 / 手机 / 密钥 / GUID / 机器名：0
- [x] git 身份与 `CITATION.cff` 作者为项目化名
- [x] 脚本改为环境变量可移植形式，并带缺失即报错的保护
- [x] 改写规则可复现：`scripts/scrub_local_paths.py`（`
--check` / `--verify` / 应用）
- [x] 哈希影响已按 P 类登记，主报告字节未变
- [x] 历史遗留已披露，且已确认从未推送

---

## B. English

### B.1 Scope and method

| Item | Content |
|---|---|
| Target | all 272 tracked files at v1.0.3 (text files; binaries and images excluded by extension) |
| Patterns | Windows absolute paths (single- and double-backslash forms), forward-slash absolute paths, Unix home/root paths, e-mail addresses, CN mobile numbers, IPv4 addresses, common secret tokens (`sk-`/`hf_`/`ghp_`/`gho_`/`github_pat_`/`AKIA`/`xox*`), machine GUIDs, machine-name shapes (`DESKTOP-`/`LAPTOP-`/`PC-XXXXX`), author-name tokens |
| Method | every hit judged by hand, separating personal identifiers, machine layout and benign strings (`127.0.0.1`, `https://`, XML namespace URLs) |
| Reproducibility | the rewrite is performed by `scripts/scrub_local_paths.py`; `--verify` re-asserts that no machine-local path is left |

### B.2 What the scan found

| Category | Hits | Action |
|---|---|---|
| **Local user name** | **61 in 10 files** | all rewritten → **0** |
| **Machine-local drive paths** | 130 in 28 files | 28 kept (see B.4), the rest made portable |
| E-mail addresses | 0 | — |
| Phone numbers | 0 | — |
| Secrets / tokens | 0 | — |
| Non-loopback IPs | 0 (only `127.0.0.1`) | benign |
| Machine GUIDs / host names | 0 | — |
| git identity | `Bonsai Refusal Editing Project` / `noreply@users.noreply.github.com` | project pseudonym, kept |
| `CITATION.cff` author | `Bonsai Refusal Editing Project` | same |
| Remote | none configured | nothing has left this machine |

### B.3 Remediation (three tiers)

**Tier 1 · personal identifiers removed (10 files, 61 hits)** — path metadata in the machine-readable artefacts rewritten to `<WORK_ROOT>`; **only path strings changed, never a number, label, verdict, score or field name**; the two secondary reports' “working root” line redacted; four scripts switched to environment variables.

**Tier 2 · portability (19 scripts + the two technical reports)** — every hard-coded local root now comes from the environment and **throws instead of silently falling back to one machine's path** (`BONSAI_ROOT`, `BONSAI_ABLATION_ROOT`, `BONSAI_MODELS_ROOT`, `BONSAI_LLAMA_PRISM_ROOT`; mapping table in A.4). The literal paths in §6.3 of the two technical reports were rewritten as symbolic roots with the mapping stated in place.

**Tier 3 · deliberate exceptions (6 files, 28 hits)** — the pre-registration snapshots and the timestamp-anchored master report stay byte-identical, because their hashes are recorded in the master report and the anchor file and rewriting them would break the “first 62,234 bytes hash-identical” and “anchored snapshot preserved byte-exactly” claims. What remains there are **drive roots only** (`D:\AI-Models`, `D:\llama-prism`, `D:\llama.cpp`, `D:\venvs`, `D:\HF_CACHE`) — **no user name, no personal data**.

### B.4 Impact on the hash chain (class-P drift)

Path rewriting changes the bytes of some released artefacts, so `data/stage4_fu/exp1_summary.json` no longer matches the hash recorded in Appendix B of the master report. This is registered as a **class-P drift** in `reports/HASH_DRIFT_NOTES.md`; **the master report itself is unchanged** and the anchored snapshot stays preserved byte-exactly in tag `v1.0.0`.

### B.5 Legacy in the history (must be known)

- Tags `v1.0.0`–`v1.0.3` still contain the pre-redaction bytes (including the user name). The repository has **never been pushed** and has no remote, so nothing was ever public.
- **Rewriting history is not recommended**: it would destroy the byte-exact anchor of `v1.0.0` and every tag's hash reference, trading a verifiable integrity chain for a clean but unanchorable history.
- The chosen handling is therefore: **zero in the current version + explicit disclosure of the history**. If a completely history-free publication is wanted, the correct route is a **new repository started from the current HEAD**, not a rewrite of this one.

### B.6 Checklist

- [x] user-name hits 61 → 0
- [x] drive paths zeroed in released artefacts and rewritable scripts; frozen files kept and disclosed
- [x] e-mail / phone / secret / GUID / host name: 0
- [x] git identity and `CITATION.cff` author are project pseudonyms
- [x] scripts portable via environment variables, with fail-fast guards
- [x] the rewrite is reproducible via `scripts/scrub_local_paths.py`
- [x] hash impact registered as class-P drift; the master report is byte-unchanged
- [x] the legacy history is disclosed and confirmed never published
