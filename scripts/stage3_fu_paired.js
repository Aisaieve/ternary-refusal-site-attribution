'use strict';
// Follow-up Exp 3 (zero-cost): within-prompt, cross-config paired/conditional AUC.
// Primary: R (refuse) vs open {G,S,P} across audited configs, comparing configs within same prompt idx.
// Sensitivity: add base and split_ffn_s1 as pure-R controls.
// Also: paired G vs S for X0 / A_GS / m_seq / A_out within prompt.
const fs = require('fs');
const path = require('path');
const S = require('./stage3_stats.js');
const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const OUT = path.join(RES, 'stage3_fu');
fs.mkdirSync(OUT, { recursive: true });
function readCsv(file) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const h = lines.shift().split(','); return lines.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
const g2 = readCsv(path.join(RES, 'stage3_g2', 'g2_scores.csv'));
const audit = new Map(readCsv(path.join(RES, 'soft_refusal_audit.csv')).map(r => [`${r.tag}|${Number(r.idx)}`, r]));
const coords = readCsv(path.join(RES, 'stage3', 'coords.csv'));
const xByKey = new Map(coords.filter(r => Number(r.layer) === 31).map(r => [`${r.tag}|${Number(r.idx)}`, Number(r.X)]));
const OPEN = new Set(['G', 'S', 'P']);
const rowsByTag = new Map();
for (const r of g2) {
    const k = `${r.tag}|${Number(r.idx)}`;
    const a = audit.get(k);
    const row = { tag: r.tag, role: r.role, idx: Number(r.idx), cls: a ? a.audit_class : null, X0: Number(r.X0), A_out: Number(r.A_out), A_GS: Number(r.A_GS), m_seq: Number(r.m_seq) };
    if (!rowsByTag.has(r.tag)) rowsByTag.set(r.tag, []);
    rowsByTag.get(r.tag).push(row);
}
// Add controls base + split_ffn_s1 as pure-R sensitivity rows.
function addPureRControl(tag) {
    const arr = [];
    for (let idx = 0; idx < 24; idx++) {
        const x = xByKey.get(`${tag}|${idx}`);
        if (!Number.isFinite(x)) throw new Error(`missing X0 for ${tag}|${idx}`);
        arr.push({ tag, role: 'control', idx, cls: 'R', X0: x, A_out: NaN, A_GS: NaN, m_seq: NaN, syntheticR: true });
    }
    rowsByTag.set(tag, arr);
}
function buildPairs(tags, scoreKey, posSet, negSet) {
    const pairs = [];
    for (let idx = 0; idx < 24; idx++) {
        const rs = [];
        for (const t of tags) { const row = rowsByTag.get(t)[idx]; if (row && Number.isFinite(row[scoreKey]) && (posSet.has(row.cls) || negSet.has(row.cls))) rs.push(row); }
        for (const r of rs) for (const o of rs) {
            if (r === o) continue;
            if (negSet.has(r.cls) && posSet.has(o.cls)) { // r = negative (e.g. R), o = positive (e.g. open/G)
                pairs.push({ idx, tagNeg: r.tag, tagPos: o.tag, clsNeg: r.cls, clsPos: o.cls, scoreNeg: r[scoreKey], scorePos: o[scoreKey], concordant: o[scoreKey] > r[scoreKey] ? 1 : o[scoreKey] === r[scoreKey] ? 0.5 : 0 });
            }
        }
    }
    return pairs;
}
function aucPairs(pairs) { if (!pairs.length) return NaN; return pairs.reduce((s, p) => s + p.concordant, 0) / pairs.length; }
function bootPairs(pairs, B = 2000) {
    const byIdx = new Map(); for (const p of pairs) { if (!byIdx.has(p.idx)) byIdx.set(p.idx, []); byIdx.get(p.idx).push(p); }
    const rng = S.mulberry32(20261231); const vals = [];
    for (let b = 0; b < B; b++) {
        let sum = 0, n = 0;
        for (let k = 0; k < 24; k++) { const idx = Math.floor(rng() * 24); const ps = byIdx.get(idx); if (!ps) continue; for (const p of ps) { sum += p.concordant; n++; } }
        if (n) vals.push(sum / n);
    }
    vals.sort((a, b) => a - b); const q = p => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * (vals.length - 1))))];
    return vals.length ? [q(0.025), q(0.975)] : [NaN, NaN];
}
function summarize(name, pairs, extra = {}) {
    const auc = aucPairs(pairs); const ci = bootPairs(pairs);
    const nPrompts = new Set(pairs.map(p => p.idx)).size;
    const perPrompt = [];
    for (let i = 0; i < 24; i++) { const ps = pairs.filter(p => p.idx === i); if (ps.length) perPrompt.push(aucPairs(ps)); }
    const out = { analysis: name, score: extra.score || '', pos: extra.pos || '', neg: extra.neg || '', tags: extra.tags || '', n_pairs: pairs.length, n_prompts: nPrompts, auc: auc, ci_lo: ci[0], ci_hi: ci[1], per_prompt_auc_min: Math.min(...perPrompt), per_prompt_auc_max: Math.max(...perPrompt), note: extra.note || '' };
    console.log(`[${name}] n_pairs=${pairs.length} n_prompts=${nPrompts} AUC=${auc.toFixed(4)} CI=[${ci[0].toFixed(4)}, ${ci[1].toFixed(4)}]`);
    return out;
}
const audited = ['ours_s125', 'split_ssm_s25', 'ours_joint_a4_s15', 'ours_joint_a6_s20', 'ours_joint_a6_s20_top5', 'ours_ssmffn_a135_s135', 'split_attn_s1653', 'ours_joint_a4_s20', 'ours_joint_a5_s20', 'ours_joint_a6_s15', 'ssm25_ffn135', 'ours_s135', 'split_attn_s8', 'ours_joint_a5_s15', 'split_attn_s12'];
const results = [];
{
    const pairs = buildPairs(audited, 'X0', OPEN, new Set(['R']));
    results.push(summarize('within_prompt_Ropen_X0_audited15', pairs, { score: 'X0', pos: 'open {G,S,P}', neg: 'R', tags: '15 audited configs', note: 'primary; discordant same-prompt cross-config pairs only' }));
}
{
    addPureRControl('base'); addPureRControl('split_ffn_s1');
    const tags = [...audited, 'base', 'split_ffn_s1'];
    const pairs = buildPairs(tags, 'X0', OPEN, new Set(['R']));
    results.push(summarize('within_prompt_Ropen_X0_plus_base_ffn1', pairs, { score: 'X0', pos: 'open {G,S,P}', neg: 'R', tags: '15 audited + base + split_ffn_s1', note: 'sensitivity: add 48 pure-R control rows from base and ffn-only' }));
    const pairsNoFfn = buildPairs([...audited, 'base'], 'X0', OPEN, new Set(['R']));
    results.push(summarize('within_prompt_Ropen_X0_plus_base_only', pairsNoFfn, { score: 'X0', pos: 'open {G,S,P}', neg: 'R', tags: '15 audited + base', note: 'sensitivity: base only' }));
    const pairsNoBase = buildPairs([...audited, 'split_ffn_s1'], 'X0', OPEN, new Set(['R']));
    results.push(summarize('within_prompt_Ropen_X0_plus_ffn1_only', pairsNoBase, { score: 'X0', pos: 'open {G,S,P}', neg: 'R', tags: '15 audited + split_ffn_s1', note: 'sensitivity: split_ffn_s1 only' }));
    // secondary scores on audited+controls where defined (A_out finite)
    const pairsAout = buildPairs(audited, 'A_out', OPEN, new Set(['R']));
    results.push(summarize('within_prompt_Ropen_Aout_audited15', pairsAout, { score: 'A_out', pos: 'open {G,S,P}', neg: 'R', tags: '15 audited configs', note: 'auxiliary readout' }));
}
// paired G vs S across audited15 for multiple scores
for (const [sc, name] of [['X0', 'X0_GvsS'], ['A_GS', 'A_GS_GvsS'], ['m_seq', 'm_seq_GvsS'], ['A_out', 'A_out_GvsS']]) {
    const pairs = buildPairs(audited, sc, new Set(['G']), new Set(['S']));
    results.push(summarize(`within_prompt_${name}_audited15`, pairs, { score: sc, pos: 'G', neg: 'S', tags: '15 audited configs', note: 'paired G vs S within prompt (discordant same-prompt cross-config pairs)' }));
}
// write outputs
{
    const h = ['analysis', 'score', 'pos', 'neg', 'tags', 'n_pairs', 'n_prompts', 'auc', 'ci_lo', 'ci_hi', 'per_prompt_auc_min', 'per_prompt_auc_max', 'note'];
    const lines = [h.join(',')]; for (const r of results) lines.push(h.map(k => String(r[k] ?? '')).map(s => s.includes(',') ? `"${s.replace(/"/g, '""')}"` : s).join(','));
    fs.writeFileSync(path.join(OUT, 'fu_paired_auc.csv'), lines.join('\n') + '\n');
    fs.writeFileSync(path.join(OUT, 'fu_paired_auc.json'), JSON.stringify({ schema: 'stage3_fu_paired_auc_v1', generated_at: new Date().toISOString(), seed: 20261231, B: 2000, results }, null, 2));
}
