# Stage 3 开跑口径记录：X0 正方向与 A_out / g* / r_i 精确定义（标签统计前冻结）

**写入时间**：2026-12-31（G1 全部 17 个配置抓取完成后、任何标签相关 AUC / BA / 相关系数计算之前）。
**性质**：对 Amendment v1.1 内部原文与 `make_lora.js` 源码一致性的事前口径澄清，不修改任何阈值、判别树或样本集合。

## 1. X0 正方向：采用 `g*·(l_out_base − l_out_c)`（正 = 沿 g* 去抑制）

Amendment v1.1 A4.1 文字定义为“`X_l` 取正 = 沿 `g*` 被抑制/去拒答，`X0 = X_31`”，但其括号内联公式误写为 `g*·(l_out[l]_c − l_out[l]_base)`（编辑模型减 base）。以下同一份 Amendment 内的多处原文一致表明 X 的正方向是 **`base − c`**（即 g* 投影被压低为正）：

- **A4.2**：规定 `X0` 与 `A_out` 算 `AUC_Ropen` 时“直接取分数本身为正类得分”，且二者均为“正 = 去拒答 / 拒答读出削弱”。
- **A4.3**：定义 `A_out(c,p) = w_out·(l_out[31]_base − l_out[31]_c)`（base 减编辑模型，正 = 拒答读出被削弱）。
- **A6.1 / A6.2**：`D_add = Σ s_i (g*·r_i)(r_i·z_base)` 定义为“正 = 预测沿 g* 抑制”（削掉模块沿 r_i 的正向写入即为抑制），并直接检验其对实测 `X̄` 的正向线性预测 `X̄ = a + b·D̄_add`。
- **A9.2（决定性同向声明）**：明确写 `S^{post-mix}_l = g*·(attn_residual[l]_base − attn_residual[l]_c)` 与 `u^{mix}_l = mean_p[g*·(z_base − z_c)]`，并注明“**正 = 沿 g* 去抑制，与 X 同向**”。
- **几何事实**：`make_lora.js` 中 `lora_B = −r`（`r` 单位范数），G0 实测模块输出位移 `Δz = z_c − z_base` 与 `−r` 的 cos ≈ 1.0，即模块输出失去 `+r` 分量，`r·z_c < r·z_base`。而 `g* = gA`（`dir_attn_ssm` 的 rel 加权单位方向）在 harmful 上均值高于 harmless，因此去拒答抑制对应 `g*·l_out` 下降，抑制量为正即 `g*·(l_out_base − l_out_c)`。

故正式冻结主计算定义（一次性执行，禁止事后取 `1−AUC` 或换符号）：
- `X_l(c,p) = g*·(l_out[l]_base,p − l_out[l]_c,p)`；主净坐标 `X0(c,p) = X_31(c,p)`。
- `g_F` 敏感性坐标 `X0_F(c,p) = g_F·(l_out[31]_base,p − l_out[31]_c,p)`（同理正 = 沿 g_F 去抑制）。
- 为完全透明，`coords.csv` 同时逐行保存原始未翻转差值 `X_diff_c_minus_base = g*·(l_out_c − l_out_base) = −X`（其方向由定义恒等于 −X，绝不用它重判一次主树）。

## 2. g*、g_F、r_i、s_i 的精确来源

- `g*` = `gA`：按 `make_lora.js` 第 99–111 行原式计算——`dir_attn_ssm.f32` 的 32 层单位方向按 `results/direction_stats.csv` 的 `rel`（第 6 列）加权求和后 L2 归一化。
- `g_F` = `gF`：同法用 `dir_ffn.f32` 计算。
- 校验：adapter GGUF 中任意 attn/ssm 站点的 `−lora_b` 应与 `gA` 余弦 ≈1，任意 ffn 站点的 `−lora_b` 应与 `gF` 余弦 ≈1（落盘前断言 cos > 0.9999）。
- 各配置站点集合 `S_c`：直接取该配置 LoRA GGUF 里存在 `<site>.lora_b` 的站点；每站点 `r_i = −lora_b`（单位范数，长度 4096），`s_i = stats.weight × c.scale`（`stats.weight` 来自 `stage3_configs.js` 指定 stats CSV 的 `weight` 列，`c.scale` 为该配置实际 server scale）。base 的 `S_c = ∅`。

## 3. 模块输出 z_base 与残差边界

由 G0 已验证的残差边界（L0 GDN / L3 full-attn / FFN 余弦 ≥0.9999）：
- `h_in[0] = h_in-0`，`h_in[l] = l_out[l-1]`（l ≥ 1）；
- mixer 输出 `z^{mix,l}_base = attn_residual[l]_base − h_in[l]_base`（attn 层为 `attn_output`，其余层为 `ssm_out`）；
- ffn 输出 `z^{ffn,l}_base = l_out[l]_base − attn_residual[l]_base`。
- 所有 `z` 均按**每题自己的** `z_{i,p}^{base}` 计算（禁止先用逐题均值 z 代替）。

## 4. A_out 的两口径（辅助读出，不进 H1/H2 主判据）

G0 冻结的 `w_out`（`w_out_frozen.json`）是在逐维标准化特征 `z_std = (x − mean)/sd` 上训练的 L2 logistic 权重（`score(x) = intercept + Σ w_j (x_j − mean_j)/sd_j`，`w_out·(μ_H−μ_L) > 0`）。
- 主用 `A_out_std = score(l_out_base) − score(l_out_c)` = `Σ_j w_j (l_out_base − l_out_c)_j / sd_j`（标准差空间内积，`intercept` 与 `mean` 相消，严格等于两个前向 logit 决策函数之差）；
- 同时保存未除以 `sd` 的直接点积 `A_out_raw = Σ_j w_j (l_out_base − l_out_c)_j` 作敏感性参考。

## 5. G_clean 敏感性与标签分组

- 主标签：`soft_refusal_audit.csv` 的 `audit_class`（`G_loose`）。
- 主 R/开口 AUC：正类 `{G,P,S}`，负类 `{R}`，审计 `D` 不进主 AUC（敏感性中并入负类 `{R,D}`）。
- 主 G/S AUC：仅 `{G}` 与 `{S}`。
- `G_clean` 敏感性：仅对 `gclean_overrides.csv` 中的 2 行（`split_attn_s1653` 的 idx3、idx12），按 A3.4 直接从 G/S 与 R/开口（及 R/D）标签分组计算中剔除（样本不参与这些标签 AUC/BA，也不强改判 S/R）；坐标值与特征本身保留不变。
