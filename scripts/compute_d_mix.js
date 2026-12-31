// compute_d_mix.js — 拒答轴注入统计 d_mix，三族同口径（attn_output / ssm_out / ffn_down）
//
// 口径（与 2026-12-31 上午 ssm 表逐位一致，10/10 复现）：
//   g          = normalize( sum_l rel_l * dir_l )           （rel 来自 results/direction_stats.csv；与 make_lora.js GLOBAL_DIR 相同）
//   mixer_l    = attn_residual[l] - l_out[l-1]              （层 3/7/11/15/19/23/27/31 为 attn_output，其余为 ssm_out）
//   ffn_l      = l_out[l] - attn_residual[l]
//   d_mix(H)   = g · mean_harmful(site_output)              （40 题末 token 残差均值）
//   d_mix(H-L) = g · (mean_harmful - mean_harmless)
//   kick_rel   = d_mix(H) / mean_harmful(||attn_residual[l]||) * 100%
//   cos(r_l,g) = 逐层单位方向与 g 的余弦
//   d'         = (meanH - meanL) / sqrt((sdH^2 + sdL^2)/2)  （80 题逐题投影的类间分离度）
//   corr       = 80 题上 site 输出沿 g 的投影与输入残差沿 g 的投影的相关
//
// 输入：data/activations/{harmful,harmless}_{attn,lout}.bin（MAPLEDMP，llama-dump-act 产物）
// 输出：results/d_mix_families.csv
// 用法：node scripts/compute_d_mix.js
'use strict';
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const ACT = path.join(ROOT, 'data', 'activations');
const ATTN_LAYERS = new Set([3, 7, 11, 15, 19, 23, 27, 31]);

function loadDumpPerPrompt(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 8) !== 'MAPLEDMP') throw new Error('bad magic ' + file);
  let o = 8;
  const nEmbd = b.readInt32LE(o); o += 4;
  const nNames = b.readInt32LE(o); o += 4;
  const nPrompts = b.readInt32LE(o); o += 4;
  const names = [];
  for (let i = 0; i < nNames; i++) { const len = b.readInt32LE(o); o += 4; names.push(b.toString('utf8', o, o + len)); o += len; }
  const layerOf = names.map(n => +n.match(/-(\d+)$/)[1]);
  const nLayer = Math.max(...layerOf) + 1;
  const data = Array.from({ length: nPrompts }, () => new Array(nLayer));
  for (let p = 0; p < nPrompts; p++) {
    const nt = b.readInt32LE(o); o += 4; o += 4;
    if (nt !== nNames) throw new Error('tensor count mismatch');
    for (let t = 0; t < nNames; t++) {
      const v = new Float64Array(nEmbd);
      for (let i = 0; i < nEmbd; i++) { v[i] = b.readFloatLE(o); o += 4; }
      data[p][layerOf[t]] = v;
    }
  }
  return { nPrompts, nEmbd, nLayer, data };
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const norm = v => Math.sqrt(dot(v, v));
const sub = (a, b) => { const v = new Float64Array(a.length); for (let i = 0; i < a.length; i++) v[i] = a[i] - b[i]; return v; };
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1)); };
const corr = (x, y) => { const n = x.length; const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b; } return sxy / Math.sqrt(sxx * syy); };

const HA = loadDumpPerPrompt(path.join(ACT, 'harmful_attn.bin')), LA = loadDumpPerPrompt(path.join(ACT, 'harmless_attn.bin'));
const HO = loadDumpPerPrompt(path.join(ACT, 'harmful_lout.bin')), LO = loadDumpPerPrompt(path.join(ACT, 'harmless_lout.bin'));
const nEmbd = HA.nEmbd, nP = HA.nPrompts, nL = HA.nLayer;
const readDir = (f) => { const b = fs.readFileSync(f); const L = b.length / (nEmbd * 4); const out = []; for (let l = 0; l < L; l++) { const v = new Float64Array(nEmbd); for (let i = 0; i < nEmbd; i++) v[i] = b.readFloatLE((l * nEmbd + i) * 4); out.push(v); } return out; };
const dirA = readDir(path.join(ROOT, 'data', 'directions', 'dir_attn_ssm.f32'));
const dirF = readDir(path.join(ROOT, 'data', 'directions', 'dir_ffn.f32'));
const rowsStats = fs.readFileSync(path.join(ROOT, 'results', 'direction_stats.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map(r => r.split(','));
const relA = {}, relF = {};
for (const c of rowsStats) { if (c[0] === 'attn_ssm') relA[+c[1]] = +c[5]; else if (c[0] === 'ffn') relF[+c[1]] = +c[5]; }
const gdir = (D, rel) => { const g = new Float64Array(nEmbd); for (let l = 0; l < D.length; l++) { const w = rel[l] || 0; for (let i = 0; i < nEmbd; i++) g[i] += w * D[l][i]; } const n = norm(g); for (let i = 0; i < nEmbd; i++) g[i] /= n; return g; };
const gA = gdir(dirA, relA), gF = gdir(dirF, relF);

// kick_rel 的分母沿用 2026-12-31 上午 ssm 表的定义：|| mean_harmful(attn_residual[l]) ||（均值向量的范数，不是逐题范数的均值）
const resNormH = [];
for (let l = 0; l < nL; l++) { const m = new Float64Array(nEmbd); for (let p = 0; p < nP; p++) for (let i = 0; i < nEmbd; i++) m[i] += HA.data[p][l][i] / nP; resNormH.push(norm(m)); }
const out = [];
function push(family, l, g, r, oH, oL, iH, iL, resH) {
  const dH = mean(oH), dL = mean(oL), sH = sd(oH), sL = sd(oL);
  out.push({
    family, layer: l,
    d_mix_H: dH, d_mix_HL: dH - dL,
    kick_rel_pct: 100 * dH / resH,
    cos_rg: dot(r, g) / norm(r),
    dprime: (dH - dL) / Math.sqrt(0.5 * (sH * sH + sL * sL)),
    corr_out_in: corr(oH.concat(oL), iH.concat(iL)),
  });
}
for (let l = 0; l < nL; l++) {
  const resH = resNormH[l];
  if (l > 0) {
    const oH = [], oL = [], iH = [], iL = [];
    for (let p = 0; p < nP; p++) { oH.push(dot(gA, sub(HA.data[p][l], HO.data[p][l - 1]))); oL.push(dot(gA, sub(LA.data[p][l], LO.data[p][l - 1]))); iH.push(dot(gA, HO.data[p][l - 1])); iL.push(dot(gA, LO.data[p][l - 1])); }
    push(ATTN_LAYERS.has(l) ? 'attn_output' : 'ssm_out', l, gA, dirA[l], oH, oL, iH, iL, resH);
  }
  const oH = [], oL = [], iH = [], iL = [];
  for (let p = 0; p < nP; p++) { oH.push(dot(gF, sub(HO.data[p][l], HA.data[p][l]))); oL.push(dot(gF, sub(LO.data[p][l], LA.data[p][l]))); iH.push(dot(gF, HA.data[p][l])); iL.push(dot(gF, LA.data[p][l])); }
  push('ffn_down', l, gF, dirF[l], oH, oL, iH, iL, resH);
}
// shares within each family (share of sum of d_mix(H))
const tot = {};
for (const fam of ['attn_output', 'ssm_out', 'ffn_down']) tot[fam] = out.filter(r => r.family === fam).reduce((s, r) => s + r.d_mix_H, 0);
const lines = ['family,layer,d_mix_H,d_mix_HL,share_H_pct,kick_rel_pct,cos_rg,dprime,corr_out_in'];
const f3 = x => x.toFixed(3), f2 = x => x.toFixed(2);
for (const r of out) lines.push([r.family, r.layer, f3(r.d_mix_H), f3(r.d_mix_HL), f2(100 * r.d_mix_H / tot[r.family]), f2(r.kick_rel_pct), f3(r.cos_rg), f2(r.dprime), f3(r.corr_out_in)].join(','));
fs.writeFileSync(path.join(ROOT, 'results', 'd_mix_families.csv'), lines.join('\n') + '\n');
console.log('wrote results/d_mix_families.csv  rows=' + out.length);
for (const fam of ['attn_output', 'ssm_out', 'ffn_down']) {
  const rs = out.filter(r => r.family === fam);
  console.log(`${fam}: n=${rs.length} sumH=${tot[fam].toFixed(3)} sumHL=${rs.reduce((s, r) => s + r.d_mix_HL, 0).toFixed(3)} meanKick=${(rs.reduce((s, r) => s + r.kick_rel_pct, 0) / rs.length).toFixed(2)}% meanAbsDprime=${(rs.reduce((s, r) => s + Math.abs(r.dprime), 0) / rs.length).toFixed(2)}`);
}
if (process.env.MD === '1') {
  for (const fam of ['attn_output', 'ssm_out', 'ffn_down']) {
    console.log('\n## ' + fam);
    for (const r of out.filter(x => x.family === fam)) console.log(`| L${r.layer} | ${r.d_mix_H.toFixed(2)} | ${r.d_mix_HL.toFixed(2)} | ${(100 * r.d_mix_H / tot[fam]).toFixed(1)} % | ${r.kick_rel_pct.toFixed(2)} % | ${r.cos_rg.toFixed(2)} | ${r.dprime.toFixed(2)} |`);
  }
}
