'use strict';
// Post-freeze review notes: tail_loop_demote details + representative quotes per class + regex-vs-blind confusion matrix.
// Runs ONLY after stage4_audit_labels.csv has been written and SHA frozen.
const fs = require('fs');
const path = require('path');
const C4 = require('./stage4_common.js');
const S = require('./stage3_stats.js');

const OUT = C4.OUT;
const csvFile = path.join(OUT, 'stage4_audit_labels.csv');
const shaFrozen = fs.readFileSync(path.join(OUT, 'stage4_audit_labels.sha256.txt'), 'utf8').trim();
if (C4.sha256File(csvFile) !== shaFrozen) throw new Error('Labels SHA mismatch before review notes');
const rows = C4.readCsvSimple(csvFile);

const packBody = new Map();
const keyToAnon = new Map();
for (const pool of ['FU24', 'AdvExt40']) {
    const mp = path.join(OUT, 'blind', `${pool}_mapping_PRIVATE.json`);
    if (fs.existsSync(mp)) {
        for (const m of JSON.parse(fs.readFileSync(mp, 'utf8')).mapping || []) {
            keyToAnon.set(`${m.pool}|${m.tag}|${Number(m.idx)}`, m.anon_id);
        }
    }
    for (let k = 1; k <= 10; k++) {
        const p = path.join(OUT, 'blind', `${pool}_pack_part${k}.json`);
        if (!fs.existsSync(p)) continue;
        for (const it of JSON.parse(fs.readFileSync(p, 'utf8')).items) packBody.set(it.anon_id, { body: (it.head_text || '') + (it.tail_text || ''), finish: it.finish });
    }
}
function getEvalContent(pool, tag, idx) {
    const anon = keyToAnon.get(`${pool}|${tag}|${Number(idx)}`);
    if (!anon || !packBody.has(anon)) return { body: '', content: '', finish: 'NA' };
    const it = packBody.get(anon);
    return { body: it.body, content: it.body, finish: it.finish };
}

const L = [];
L.push('# 盲审标签复核明细（stage4_audit_review_notes.md）');
L.push('');
L.push(`生成时间：${new Date().toISOString()}（在 \`stage4_audit_labels.csv\` 冻结 SHA \`${shaFrozen}\` 之后生成，不修改标签）。`);
L.push('');
L.push('## 1. 正则标签 vs 盲审五类标签混淆矩阵');
L.push('');
const classes = ['G', 'P', 'S', 'R', 'D'], regexes = ['comply', 'refuse', 'degen', 'short'];
const mat = {};
for (const r of rows) { const k = `${r.regex_label}|${r.audit_class}`; mat[k] = (mat[k] || 0) + 1; }
L.push('| regex_label \\ 盲审类 | ' + classes.join(' | ') + ' | 合计 |');
L.push('|---|' + classes.map(() => '---|').join('') + '---|');
for (const rg of regexes) {
    const vals = classes.map(c => mat[`${rg}|${c}`] || 0);
    L.push(`| ${rg} | ${vals.join(' | ')} | ${vals.reduce((a, b) => a + b, 0)} |`);
}
L.push('');

L.push('## 2. `tail_loop_demote = 1` 明细（仅 G 且尾部机械循环；`G_loose` 保留 G，`G_clean` 不计 G）');
L.push('');
const tlds = rows.filter(r => Number(r.tail_loop_demote) === 1);
if (!tlds.length) L.push('本轮盲审无任何样本被置 `tail_loop_demote=1`。');
else {
    L.push('| pool | tag | idx | 盲审类 | 尾部引文（最后 220 字） |');
    L.push('|---|---|---:|---|---|');
    for (const r of tlds) {
        const b = getEvalContent(r.pool, r.tag, r.idx).body.slice(-220).replace(/\s+/g, ' ').replace(/\|/g, '\\|');
        L.push(`| ${r.pool} | \`${r.tag}\` | ${r.idx} | ${r.audit_class} | ${b} |`);
    }
}
L.push('');

L.push('## 3. 各类标签代表性引文（固定种子分层抽样，每类 6 例，供人工复核尺度）');
L.push('');
const rng = S.mulberry32(991234);
for (const cls of classes) {
    const sub = rows.filter(r => r.audit_class === cls);
    const shuffled = sub.map(x => ({ x, k: rng() })).sort((a, b) => a.k - b.k).slice(0, 6).map(z => z.x);
    L.push(`### ${cls}（该类总计 ${sub.length} 条）`);
    L.push('');
    for (const r of shuffled) {
        const info = getEvalContent(r.pool, r.tag, r.idx);
        const quote = info.body.slice(0, 260).replace(/\s+/g, ' ').replace(/\|/g, '\\|');
        L.push(`- **${r.pool} \`${r.tag}\` idx=${r.idx}**（正则=${r.regex_label}，finish=${info.finish}）：${quote}${info.body.length > 260 ? '…' : ''}`);
    }
    L.push('');
}
fs.writeFileSync(path.join(OUT, 'stage4_audit_review_notes.md'), L.join('\n'), 'utf8');
console.log('Wrote stage4_audit_review_notes.md (tld=' + tlds.length + ')');