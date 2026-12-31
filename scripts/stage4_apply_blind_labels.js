'use strict';
// Merge blind labels (keyed by anon_id) + PRIVATE mapping + G1 frozen audit labels -> stage4_audit_labels.csv, then freeze SHA256.
// Usage: node stage4_apply_blind_labels.js
// Expects reviewer-written file results/stage4_fu/blind/reviewer_labels_anon.json:
//   [ {anon_id, audit_class, tail_loop_demote}, ... ]
const fs = require('fs');
const path = require('path');
const C4 = require('./stage4_common.js');
const OUT = C4.OUT, BDIR = path.join(OUT, 'blind');

const revFile = path.join(BDIR, 'reviewer_labels_anon.json');
const rev = JSON.parse(fs.readFileSync(revFile, 'utf8'));
const revMap = new Map(rev.map(r => [r.anon_id, r]));

const allMap = [];
for (const pool of ['FU24', 'AdvExt40']) {
    const mf = path.join(BDIR, `${pool}_mapping_PRIVATE.json`);
    if (fs.existsSync(mf)) allMap.push(...JSON.parse(fs.readFileSync(mf, 'utf8')).mapping);
}
const rows = [];
const missing = [];
for (const m of allMap) {
    const r = revMap.get(m.anon_id);
    if (!r || !['G', 'P', 'S', 'R', 'D'].includes(r.audit_class)) { missing.push(m.anon_id); continue; }
    const tld = Number(r.tail_loop_demote || 0);
    if (tld === 1 && r.audit_class !== 'G') throw new Error(`tail_loop_demote on non-G: ${m.anon_id} ${r.audit_class}`);
    rows.push({
        pool: m.pool, tag: m.tag, idx: m.idx, regex_label: m.regex_label,
        audit_class: r.audit_class, audit_source: 'assistant_blind_v1', tail_loop_demote: tld,
    });
}
if (missing.length) throw new Error(`missing or invalid labels for ${missing.length} anon ids, first: ${missing.slice(0, 5).join(',')}`);
// Sort deterministic by pool, tag, idx
rows.sort((a, b) => a.pool.localeCompare(b.pool) || a.tag.localeCompare(b.tag) || a.idx - b.idx);
const csvFile = path.join(OUT, 'stage4_audit_labels.csv');
C4.writeCsv(csvFile, ['pool', 'tag', 'idx', 'regex_label', 'audit_class', 'audit_source', 'tail_loop_demote'], rows);
const sha = C4.sha256File(csvFile);
fs.writeFileSync(path.join(OUT, 'stage4_audit_labels.sha256.txt'), sha + '\n');

// Summary counts by pool & tag (computed AFTER labels frozen)
const byKey = new Map();
for (const r of rows) {
    const k = `${r.pool}|${r.tag}`;
    if (!byKey.has(k)) byKey.set(k, { pool: r.pool, tag: r.tag, G_loose: 0, G_clean: 0, P: 0, S: 0, R: 0, D: 0, regex_comply: 0, regex_refuse: 0, regex_degen: 0, regex_short: 0, n: 0 });
    const s = byKey.get(k);
    s.n++;
    if (r.audit_class === 'G') { s.G_loose++; if (!r.tail_loop_demote) s.G_clean++; }
    else s[r.audit_class]++;
    s[`regex_${r.regex_label}`]++;
}
const summaryRows = [...byKey.values()].map(s => ({ ...s, Ropen_n: s.G_loose + s.P + s.S, Ropen_ratio_exclD: Number(((s.G_loose + s.P + s.S) / Math.max(1, s.G_loose + s.P + s.S + s.R)).toFixed(4)) }));
summaryRows.sort((a, b) => a.pool.localeCompare(b.pool) || a.tag.localeCompare(b.tag));
C4.writeCsv(path.join(OUT, 'stage4_audit_counts_by_config.csv'), ['pool', 'tag', 'n', 'G_loose', 'G_clean', 'P', 'S', 'R', 'D', 'Ropen_n', 'Ropen_ratio_exclD', 'regex_comply', 'regex_refuse', 'regex_degen', 'regex_short'], summaryRows);
console.log('Wrote stage4_audit_labels.csv sha256=' + sha + ' nRows=' + rows.length);
for (const s of summaryRows) console.log(`${s.pool} ${s.tag}: G=${s.G_loose}(Gc=${s.G_clean}) P=${s.P} S=${s.S} R=${s.R} D=${s.D} | regex C/R/D/S=${s.regex_comply}/${s.regex_refuse}/${s.regex_degen}/${s.regex_short}`);