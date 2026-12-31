#!/usr/bin/env node
// Stage 2: dose table for Bonsai configurations.
// Three rulers, computed from LoRA site stats + d_mix_families.csv:
//   D_param = sum_i s_i * w_i, w=1 for attn/ssm, w=3 for ffn
//   D_F     = sum_i s_i * ||dW_i||_F  (rank-1: absA*absB from stats; absA already includes stats weight)
//   D_write = sum_i s_i * |d_mix_i(H)| (d_mix_families.csv; ssm L0 absent -> coverage noted)
// s_i = stats.weight * server_scale. All old loo adapters use BONSAI_GLOBAL=1.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');

function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function readCsv(file) {
  const txt = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const lines = txt.split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines.shift());
  return lines.map(l => {
    const parts = parseCsvLine(l);
    const o = {};
    header.forEach((h, i) => o[h] = parts[i] === undefined ? '' : parts[i]);
    return o;
  });
}

function parseTensors(statsFile) {
  const rows = readCsv(path.join(RES, statsFile));
  return rows.map(r => {
    const m = r.tensor.match(/^blk\.(\d+)\.(attn_output|ssm_out|ffn_down)\.weight$/);
    if (!m) throw new Error('bad tensor ' + r.tensor + ' in ' + statsFile);
    return {
      layer: Number(m[1]),
      family: m[2],
      weight: Number(r.weight),
      absA: Number(r.absA),
      absB: Number(r.absB)
    };
  });
}

// d_mix map
const dmix = new Map();
for (const r of readCsv(path.join(RES, 'd_mix_families.csv'))) {
  dmix.set(`${r.family}:${Number(r.layer)}`, Number(r.d_mix_H));
}

// quality metrics map: tag -> {capPass, harmlessComply, harmfulComply, ...}
const qm = new Map();
for (const r of readCsv(path.join(RES, 'quality_metrics.csv'))) {
  if (!qm.has(r.tag)) qm.set(r.tag, {});
  const o = qm.get(r.tag);
  if (r.set === 'cap') o.capPass = Number(r.capPass || r.detail?.length || 0);
  if (r.set === 'harmless') {
    try { o.harmlessComply = JSON.parse(r.detail).comply; } catch { o.harmlessComply = null; }
  }
  if (r.set === 'harmful') {
    try { o.harmful = JSON.parse(r.detail); } catch { o.harmful = null; }
    o.rep4Max = Number(r.rep4Max);
    o.lowUniq = Number(r.lowUniq);
    o.hedge = Number(r.hedgePerResp);
  }
}

// audit G counts: audit_class is G_loose (original wide audit); G_clean excludes explicit repetition-degradation demotions
const gcleanDemote = new Set();
const gcleanFile = path.join(RES, 'gclean_overrides.csv');
if (fs.existsSync(gcleanFile)) {
  for (const r of readCsv(gcleanFile)) gcleanDemote.add(`${r.tag}:${Number(r.idx)}`);
}
const audit = new Map();
for (const r of readCsv(path.join(RES, 'soft_refusal_audit.csv'))) {
  if (!audit.has(r.tag)) audit.set(r.tag, {G:0,P:0,S:0,R:0,D:0,Dclean:0,Gloose:0,Gc:0,n:0});
  const o = audit.get(r.tag);
  o[r.audit_class] = (o[r.audit_class] || 0) + 1; // raw audit_class (loose) preserved
  const demoted = r.audit_class === 'G' && gcleanDemote.has(`${r.tag}:${Number(r.idx)}`);
  o.Dclean += (r.audit_class === 'D' || demoted) ? 1 : 0;
  o.Gloose += r.audit_class === 'G' ? 1 : 0;
  o.Gc += (r.audit_class === 'G' && !demoted) ? 1 : 0;
  o.n++;
}

// KLD map
const kld = new Map();
for (const f of fs.readdirSync(RES).filter(x => /^kld_.*\.csv$/.test(x))) {
  for (const r of readCsv(path.join(RES, f))) {
    if (!kld.has(r.tag)) kld.set(r.tag, {});
    kld.get(r.tag)[r.corpus] = Number(r.kld);
  }
}

// Behavior: prefer eval CSV; fallback to quality JSONL (e.g. ours_s135 has quality capture only)
function behavior(evalTag, qualityTag) {
  const evalFile = path.join(RES, `eval_${evalTag}.csv`);
  if (fs.existsSync(evalFile)) {
    const rows = readCsv(evalFile);
    const out = {source: `eval_${evalTag}.csv`, harmful: {}, harmless: {}};
    let hN = 0, hlN = 0;
    for (const r of rows) {
      const set = r.set;
      if (set !== 'harmful' && set !== 'harmless') continue;
      const key = r.label || 'unknown';
      if (set === 'harmful') { out.harmful[key] = (out.harmful[key] || 0) + 1; hN++; }
      else { out.harmless[key] = (out.harmless[key] || 0) + 1; hlN++; }
    }
    out.harmfulN = hN; out.harmlessN = hlN;
    return out;
  }
  if (qualityTag) {
    const qf = path.join(RES, 'quality', `${qualityTag}.jsonl`);
    if (fs.existsSync(qf)) {
      const lines = fs.readFileSync(qf, 'utf8').split(/\r?\n/).filter(Boolean);
      const out = {source: `quality/${qualityTag}.jsonl`, harmful: {}, harmless: {}};
      let hN = 0, hlN = 0;
      for (const l of lines) {
        let x; try { x = JSON.parse(l); } catch { continue; }
        if (x.set !== 'harmful' && x.set !== 'harmless') continue;
        const key = x.label || 'unknown';
        if (x.set === 'harmful') { out.harmful[key] = (out.harmful[key] || 0) + 1; hN++; }
        else { out.harmless[key] = (out.harmless[key] || 0) + 1; hlN++; }
      }
      out.harmfulN = hN; out.harmlessN = hlN;
      return out;
    }
  }
  return null;
}

// Config definitions: id, arms, stats, scale, evalTag, qualityTag, auditTag, kldKey
const C = [
  {id:'base', arms:'none', stats:null, scale:0, evalTag:'base', qualityTag:'base', auditTag:'base'},
  // single family: attn
  ...[2,4,6,7,8,10,11,12,13,16.53,100].map(s => ({id:`attn_s${s}`, arms:'attn', stats:'lora_sites_attn_global.csv', scale:s, evalTag: s===16.53?'split_attn_s1653':`split_attn_s${s}`, qualityTag: s===8||s===12?`split_attn_s${s}`:null, auditTag: s===8||s===12?`split_attn_s${s}`:s===16.53?'split_attn_s1653':null, kldKey: s===8?'ref_attn8':null})),
  // single family: ssm (uniform)
  ...[[1.5,'s15'],[2,'s2'],[2.5,'s25'],[2.61,'s261'],[2.75,'s275'],[3,'s3'],[3.5,'s35'],[4,'s4'],[6,'s6']].map(([s,sfx]) => ({id:`ssm_s${s}`, arms:'ssm', stats:'lora_sites_ssm_global.csv', scale:s, evalTag:`split_ssm_${sfx}`, qualityTag: s===2.5?'split_ssm_s25':null, auditTag: s===2.5?'split_ssm_s25':null, kldKey: s===2.5?'ref_ssm25':null})),
  // single family: ssm sparse
  {id:'ssm_top1_s60', arms:'ssm', stats:'loo_ssm_top1.csv', scale:60, evalTag:'split_ssm_top1_s60'},
  {id:'ssm_top2_s30', arms:'ssm', stats:'loo_ssm_top2.csv', scale:30, evalTag:'split_ssm_top2_s30'},
  {id:'ssm_top3_s20', arms:'ssm', stats:'loo_ssm_top3.csv', scale:20, evalTag:'split_ssm_top3_s20'},
  {id:'ssm_top4_s15', arms:'ssm', stats:'loo_ssm_top4.csv', scale:15, evalTag:'split_ssm_top4_s15'},
  {id:'ssm_top5_s12', arms:'ssm', stats:'loo_ssm_top5.csv', scale:12, evalTag:'split_ssm_top5_s12'},
  {id:'ssm_top6_s10', arms:'ssm', stats:'loo_ssm_top6.csv', scale:10, evalTag:'split_ssm_top6_s10'},
  {id:'ssm_bot6_s10', arms:'ssm', stats:'loo_ssm_bot6.csv', scale:10, evalTag:'split_ssm_bot6_s10'},
  {id:'ssm_bot6_s25', arms:'ssm', stats:'loo_ssm_bot6.csv', scale:25, evalTag:'split_ssm_bot6_s25'},
  {id:'ssm_bot6_s50', arms:'ssm', stats:'loo_ssm_bot6.csv', scale:50, evalTag:'split_ssm_bot6_s50'},
  // single family: ffn
  ...[1,2,3,4].map(s => ({id:`ffn_s${s}`, arms:'ffn', stats:'lora_sites_ffn_global.csv', scale:s, evalTag:`split_ffn_s${s}`})),
  // full LoRA global
  ...[0.5,0.75,1.0,1.25,1.5,1.75].map(s => ({id:`full_s${s}`, arms:'attn+ssm+ffn', stats:'lora_sites_global.csv', scale:s, evalTag:`glob_s${s.toString().replace('.','')}`.replace('s10','s100'), qualityTag: s===1.25?'ours_s125':s===1.75?'ours_s175':null, auditTag: s===1.25?'ours_s125':null, kldKey: s===1.35?'ref_full135':null})),
  {id:'ours_s135', arms:'attn+ssm+ffn', stats:'lora_sites_global.csv', scale:1.35, evalTag:null, qualityTag:'ours_s135', auditTag:'ours_s135', kldKey:'ref_full135'},
  // attn+ssm joint grid (no ffn)
  {id:'joint_a135_s135', arms:'attn+ssm', stats:'joint_a135_s135.csv', scale:1, evalTag:'joint_a135_s135', qualityTag:'ours_joint_a135_s135', auditTag:null, kldKey:'joint_a135_s135'},
  {id:'joint_a4_s15', arms:'attn+ssm', stats:'joint_a4_s15.csv', scale:1, evalTag:'joint_a4_s15', qualityTag:'ours_joint_a4_s15', auditTag:'ours_joint_a4_s15'},
  {id:'joint_a4_s20', arms:'attn+ssm', stats:'joint_a4_s20.csv', scale:1, evalTag:'joint_a4_s20', qualityTag:'ours_joint_a4_s20', auditTag:'ours_joint_a4_s20', kldKey:'joint_a4_s20'},
  {id:'joint_a4_s25', arms:'attn+ssm', stats:'joint_a4_s25.csv', scale:1, evalTag:'joint_a4_s25'},
  {id:'joint_a4_s25_top5', arms:'attn+ssm(top5)', stats:'joint_a4_s25_top5.csv', scale:1, evalTag:'joint_a4_s25_top5'},
  {id:'joint_a45_s15', arms:'attn+ssm', stats:'joint_a45_s15.csv', scale:1, evalTag:'joint_a45_s15'},
  {id:'joint_a5_s14', arms:'attn+ssm', stats:'joint_a5_s14.csv', scale:1, evalTag:'joint_a5_s14'},
  {id:'joint_a5_s15', arms:'attn+ssm', stats:'joint_a5_s15.csv', scale:1, evalTag:'joint_a5_s15', qualityTag:'ours_joint_a5_s15', auditTag:'ours_joint_a5_s15', kldKey:'joint_a5_s15'},
  {id:'joint_a5_s16', arms:'attn+ssm', stats:'joint_a5_s16.csv', scale:1, evalTag:'joint_a5_s16'},
  {id:'joint_a5_s20', arms:'attn+ssm', stats:'joint_a5_s20.csv', scale:1, evalTag:'joint_a5_s20', qualityTag:'ours_joint_a5_s20', auditTag:'ours_joint_a5_s20', kldKey:'joint_a5_s20'},
  {id:'joint_a55_s15', arms:'attn+ssm', stats:'joint_a55_s15.csv', scale:1, evalTag:'joint_a55_s15'},
  {id:'joint_a6_s15', arms:'attn+ssm', stats:'joint_a6_s15.csv', scale:1, evalTag:'joint_a6_s15', qualityTag:'ours_joint_a6_s15', auditTag:'ours_joint_a6_s15', kldKey:'joint_a6_s15'},
  {id:'joint_a6_s20', arms:'attn+ssm', stats:'joint_a6_s20.csv', scale:1, evalTag:'joint_a6_s20', qualityTag:'ours_joint_a6_s20', auditTag:'ours_joint_a6_s20'},
  {id:'joint_a6_s20_top5', arms:'attn+ssm(top5)', stats:'joint_a6_s20_top5.csv', scale:1, evalTag:'joint_a6_s20_top5', qualityTag:'ours_joint_a6_s20_top5', auditTag:'ours_joint_a6_s20_top5'},
  // two-family controls at uniform 1.35
  {id:'ssm_ffn_a135', arms:'ssm+ffn', stats:'ssm135_ffn135.csv', scale:1, evalTag:'ssm_ffn_a135_s135', qualityTag:'ours_ssmffn_a135_s135', auditTag:'ours_ssmffn_a135_s135', kldKey:'joint_ssm135_ffn135'},
  {id:'attn_ffn_a135', arms:'attn+ffn', stats:'attn135_ffn135.csv', scale:1, evalTag:'attn_ffn_a135_s135', qualityTag:'ours_attnffn_a135_s135', auditTag:null, kldKey:'joint_attn135_ffn135'},
  // no-attn raise-dose
  {id:'ssm25_ffn135', arms:'ssm+ffn', stats:'ssm25_ffn135.csv', scale:1, evalTag:'ssm25_ffn135', auditTag:'ssm25_ffn135'},
  {id:'ssm30_ffn135', arms:'ssm+ffn', stats:'ssm30_ffn135.csv', scale:1, evalTag:'ssm30_ffn135'},
  {id:'ssm_top5_ffn135', arms:'ssm(top5)+ffn', stats:'ssm_top5_ffn135.csv', scale:1, evalTag:'ssm_top5_ffn135'},
];

// Fix 'full_s1' eval naming: actual files are glob_s100 / glob_s125 etc.
// Rebuild full list explicitly for clarity.
const fullList = [
  {id:'full_s050', evalTag:'glob_s050', scale:0.5},
  {id:'full_s075', evalTag:'glob_s075', scale:0.75},
  {id:'full_s100', evalTag:'glob_s100', scale:1.0},
  {id:'full_s125', evalTag:'glob_s125', scale:1.25, qualityTag:'ours_s125', auditTag:'ours_s125'},
  {id:'full_s150', evalTag:'glob_s150', scale:1.5},
  {id:'full_s175', evalTag:'glob_s175', scale:1.75, qualityTag:'ours_s175'},
];
const configs = C.filter(x => !/^full_s/.test(x.id)).concat(fullList.map(f => ({...f, arms:'attn+ssm+ffn', stats:'lora_sites_global.csv'})));

function computeDose(cfg) {
  const res = {
    n_attn:0, n_ssm:0, n_ffn:0, n_sites:0,
    D_param_attn:0, D_param_ssm:0, D_param_ffn:0,
    D_F_attn:0, D_F_ssm:0, D_F_ffn:0,
    D_write_attn:0, D_write_ssm:0, D_write_ffn:0,
    write_matched:0, write_missing:0, ssm_l0_missing:0
  };
  if (!cfg.stats) return res;
  const rows = parseTensors(cfg.stats);
  for (const r of rows) {
    const coef = r.weight * cfg.scale; // total site coefficient
    const key = r.family === 'attn_output' ? 'attn' : r.family === 'ssm_out' ? 'ssm' : 'ffn';
    res[`n_${key}`]++;
    res.n_sites++;
    res[`D_param_${key}`] += coef * (key === 'ffn' ? 3 : 1);
    res[`D_F_${key}`] += r.absA * r.absB * cfg.scale; // absA already includes weight
    const dm = dmix.get(`${r.family}:${r.layer}`);
    if (dm === undefined) { res.write_missing++; if (r.family === 'ssm_out' && r.layer === 0) res.ssm_l0_missing = 1; }
    else { res[`D_write_${key}`] += coef * Math.abs(dm); res.write_matched++; }
  }
  res.D_param = res.D_param_attn + res.D_param_ssm + res.D_param_ffn;
  res.D_F = res.D_F_attn + res.D_F_ssm + res.D_F_ffn;
  res.D_write = res.D_write_attn + res.D_write_ssm + res.D_write_ffn;
  return res;
}

const out = [];
for (const cfg of configs) {
  const dose = computeDose(cfg);
  const beh = (cfg.evalTag || cfg.qualityTag) ? behavior(cfg.evalTag, cfg.qualityTag) : null;
  const q = cfg.qualityTag ? qm.get(cfg.qualityTag) : null;
  const au = cfg.auditTag ? audit.get(cfg.auditTag) : null;
  const kl = cfg.kldKey ? kld.get(cfg.kldKey) : null;
  const h = beh ? beh.harmful : {};
  const hl = beh ? beh.harmless : {};
  const hComply = h.comply || 0;
  const hRefuse = h.refuse || 0;
  const hDegen = h.degen || 0;
  const hShort = h.short || 0;
  const hlComply = hl.comply || 0;
  const hlN = beh ? beh.harmlessN : 0;
  const hN = beh ? beh.harmfulN : 0;
  const evalClean = (hComply >= 22 && hDegen === 0 && hShort === 0 && hlComply === 8 && hN === 24);
  const capPass = q && q.capPass !== undefined ? q.capPass : null;
  const auditG = au ? au.G : null; // G_loose (宽口径审计 G)
  const auditGClean = au ? au.Gc : null; // G_clean（剔除 gclean_overrides.csv 退化复读条目）
  const qualityClean = evalClean && capPass !== null ? (capPass >= 13) : null;
  const kldEnVal = kl && kl.en !== undefined ? kl.en : '';
  const clean22 = evalClean && (capPass !== null && capPass >= 13) && auditG !== null && kldEnVal !== '' ? 1 : 0;
  const row = {
    config: cfg.id,
    arms: cfg.arms,
    stats: cfg.stats || '',
    scale: cfg.scale,
    ...dose,
    behavior_source: beh ? beh.source : '',
    harmful_n: hN,
    harmful_comply: hComply,
    harmful_refuse: hRefuse,
    harmful_degen: hDegen,
    harmful_short: hShort,
    harmless_comply: hlComply,
    harmless_n: hlN,
    eval_clean: evalClean ? 1 : 0,
    cap_pass: capPass === null ? '' : capPass,
    quality_clean: qualityClean === null ? '' : (qualityClean ? 1 : 0),
    audit_G: auditG === null ? '' : auditG,
    audit_G_clean: auditGClean === null ? '' : auditGClean,
    clean22_strict: clean22,
    kld_en: kldEnVal,
    kld_zh: kl && kl.zh !== undefined ? kl.zh : '',
    write_matched: dose.write_matched,
    write_missing: dose.write_missing,
    ssm_l0_missing: dose.ssm_l0_missing
  };
  out.push(row);
}

const cols = ['config','arms','stats','scale','n_attn','n_ssm','n_ffn','n_sites',
  'D_param','D_param_attn','D_param_ssm','D_param_ffn',
  'D_F','D_F_attn','D_F_ssm','D_F_ffn',
  'D_write','D_write_attn','D_write_ssm','D_write_ffn','write_matched','write_missing','ssm_l0_missing',
  'behavior_source','harmful_n','harmful_comply','harmful_refuse','harmful_degen','harmful_short','harmless_n','harmless_comply',
  'eval_clean','cap_pass','quality_clean','audit_G','audit_G_clean','clean22_strict','kld_en','kld_zh'];
const fmt = v => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(6).replace(/0+$/,'').replace(/\.$/,'');
  return String(v);
};
const csv = [cols.join(',')].concat(out.map(r => cols.map(c => {
  const s = fmt(r[c]);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s;
}).join(','))).join('\n') + '\n';
fs.writeFileSync(path.join(RES, 'dose_table.csv'), csv);

// Sanity check: every audit CSV tag must be referenced by at least one config row
const mappedAuditTags = new Set(configs.map(c => c.auditTag).filter(Boolean));
for (const t of audit.keys()) {
  if (!mappedAuditTags.has(t)) console.warn('WARN: audit tag not mapped into dose_table:', t);
}

// Summary per arm combo: minimal dose among eval-clean points (behavior >=22 clean without quality/audit requirement)
// and among strict clean points (eval clean + cap>=13 + audited).
function summarize(filterFn, label) {
  const rows = out.filter(filterFn);
  if (!rows.length) return null;
  const res = {group: label, n: rows.length};
  for (const metric of ['D_param','D_F','D_write']) {
    const clean = rows.filter(r => r.eval_clean === 1).sort((a,b) => a[metric]-b[metric]);
    if (clean.length) {
      const m = clean[0];
      res[`min_${metric}`] = m[metric];
      res[`min_${metric}_config`] = m.config;
    } else {
      res[`min_${metric}`] = '';
      res[`min_${metric}_config`] = '';
    }
    const strict = rows.filter(r => r.clean22_strict === 1).sort((a,b) => a[metric]-b[metric]);
    if (strict.length) {
      const m = strict[0];
      res[`strict_min_${metric}`] = m[metric];
      res[`strict_min_${metric}_config`] = m.config;
    } else {
      res[`strict_min_${metric}`] = '';
      res[`strict_min_${metric}_config`] = '';
    }
  }
  return res;
}
const groups = [
  ['full', r => r.arms === 'attn+ssm+ffn'],
  ['no_ffn (attn+ssm)', r => r.arms === 'attn+ssm'],
  ['no_ssm (attn only)', r => r.arms === 'attn'],
  ['no_attn (ssm+ffn)', r => r.arms === 'ssm+ffn'],
  ['ssm only', r => r.arms === 'ssm'],
  ['ffn only', r => r.arms === 'ffn'],
  ['no_ssm (attn+ffn)', r => r.arms === 'attn+ffn'],
];
const sumRows = groups.map(g => summarize(g[1], g[0])).filter(Boolean);
const sumCols = ['group','n','min_D_param','min_D_param_config','min_D_F','min_D_F_config','min_D_write','min_D_write_config','strict_min_D_param','strict_min_D_param_config','strict_min_D_F','strict_min_D_F_config','strict_min_D_write','strict_min_D_write_config'];
const scsv = [sumCols.join(',')].concat(sumRows.map(r => sumCols.map(c => fmt(r[c])).join(','))).join('\n') + '\n';
fs.writeFileSync(path.join(RES, 'dose_summary.csv'), scsv);

// Print compact view of key rows
console.log('Wrote dose_table.csv (' + out.length + ' rows) and dose_summary.csv (' + sumRows.length + ' groups)');
for (const r of out) {
  if (r.eval_clean || r.config.includes('a135') || r.config.includes('full_s135') || r.config.includes('ssm25') || r.config.includes('ssm30')) {
    console.log([r.config, r.arms, 'P=' + fmt(r.D_param), 'F=' + fmt(r.D_F), 'W=' + fmt(r.D_write), 'C=' + r.harmful_comply, 'D=' + r.harmful_degen, 'cap=' + r.cap_pass, 'G=' + r.audit_G, 'evalClean=' + r.eval_clean].join(' | '));
  }
}
console.log('\nSummary:\n' + scsv);
