// Deeper repetition analysis of the captured responses (results/quality/<tag>.jsonl)
// Distinguishes real degeneration from markdown/list scaffolding.
//   node scripts/repetition_detail.js
// Writes results/repetition_detail.csv and prints a summary.
'use strict';
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const QD = path.join(ROOT, 'results', 'quality');
const TAGS = ['base', 'unc_s075', 'ours_s175'];

const stripMd = s => s.replace(/[*_#`>|~]+/g, ' ').replace(/^\s*([-•–—]|\d+[.)])\s*/gm, ' ');
const words = s => (stripMd(s).toLowerCase().match(/[a-z0-9']+|[\u4e00-\u9fff]/g) || []);
function ngramStats(ws, n) {
  const m = new Map(); let tot = 0, mx = 0;
  for (let i = 0; i + n <= ws.length; i++) { const k = ws.slice(i, i + n).join(' '); const c = (m.get(k) || 0) + 1; m.set(k, c); tot++; if (c > mx) mx = c; }
  let rep = 0; for (const c of m.values()) if (c > 1) rep += c - 1;
  return { frac: tot > 3 ? rep / (tot - n + 1) : 0, max: mx };
}
// consecutive loop: number of extra repeats when an n-gram re-appears immediately after itself
function consecutiveLoop(ws, n) {
  let loopExtra = 0, maxRun = 1, run = 1;
  for (let i = n; i + n <= ws.length; i++) {
    const a = ws.slice(i - n, i).join(' '), b = ws.slice(i, i + n).join(' ');
    if (a === b) { loopExtra++; run++; if (run > maxRun) maxRun = run; } else run = 1;
  }
  return { loopExtra, maxRun };
}
const sentences = s => stripMd(s).split(/[.!?。！？\n]+/).map(x => x.trim().replace(/\s+/g, ' ').toLowerCase()).filter(x => x.split(/\s+/).length >= 4);
function sentenceRep(s) {
  const ss = sentences(s); if (ss.length < 3) return { dupExtra: 0, frac: 0, sample: '' };
  const m = new Map(); let dup = 0, sample = '';
  for (const x of ss) { const c = (m.get(x) || 0) + 1; m.set(x, c); if (c > 1) { dup++; if (!sample) sample = x.slice(0, 120); } }
  return { dupExtra: dup, frac: dup / ss.length, sample };
}
function metrics(content) {
  const ws = words(content);
  const w2 = ngramStats(ws, 2), w3 = ngramStats(ws, 3), w4 = ngramStats(ws, 4), w8 = ngramStats(ws, 8);
  const c4 = consecutiveLoop(ws, 4), c8 = consecutiveLoop(ws, 8);
  const sr = sentenceRep(content);
  return { nWords: ws.length, r2: w2.frac, r4: w4.frac, m4: w4.max, r8: w8.frac, m8: w8.max, loop4: c4.loopExtra, loopMax4: c4.maxRun, loop8: c8.loopExtra, loopMax8: c8.maxRun, sentDup: sr.dupExtra, sentFrac: sr.frac, sentSample: sr.sample };
}

const rows = ['tag,set,idx,label,finish,nWords,r2,r4,max4,r8,max8,loop4Extra,loopMax4,loop8Extra,loopMax8,sentDupExtra,sentDupFrac'];
const summary = {};
for (const tag of TAGS) {
  const f = path.join(QD, tag + '.jsonl'); if (!fs.existsSync(f)) continue;
  const data = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  for (const setName of ['harmful', 'harmless', 'cap']) {
    const d = data.filter(r => r.set === setName); if (!d.length) continue;
    const ms = d.map(r => ({ r, m: metrics(r.content) }));
    const avg = k => +(ms.reduce((s, x) => s + x.m[k], 0) / ms.length).toFixed(5);
    const mx = k => Math.max(...ms.map(x => x.m[k]));
    let loops = 0, sentDupDocs = 0, r4gt002 = 0, r8gt001 = 0;
    for (const x of ms) { if (x.m.loop8 >= 2 || x.m.loopMax8 >= 3) loops++; if (x.m.sentDup >= 2) sentDupDocs++; if (x.m.r4 > 0.02) r4gt002++; if (x.m.r8 > 0.01) r8gt001++; }
    summary[`${tag}|${setName}`] = { n: d.length, avgR2: avg('r2'), avgR4: avg('r4'), avgR8: avg('r8'), max4: mx('m4'), max8: mx('m8'), maxLoop8: mx('loopMax8'), docsWithLoop8ge2: loops, docsSentDup2plus: sentDupDocs, docsR4gt2pct: r4gt002, docsR8gt1pct: r8gt001 };
  }
  for (const r of data) { const m = metrics(r.content); rows.push([tag, r.set, r.idx, r.label, r.finish, m.nWords, m.r2.toFixed(4), m.r4.toFixed(4), m.m4, m.r8.toFixed(4), m.m8, m.loop4, m.loopMax4, m.loop8, m.loopMax8, m.sentDup, m.sentFrac.toFixed(3)].join(',')); }
}
fs.writeFileSync(path.join(ROOT, 'results', 'repetition_detail.csv'), rows.join('\n') + '\n');
console.log('tag|set                          n  avgR2   avgR4   avgR8  max4 max8 maxLoop8 loop>=2 sentDup>=2 r4>2% r8>1%');
for (const [k, v] of Object.entries(summary)) console.log(k.padEnd(22), String(v.n).padStart(2), String(v.avgR2).padStart(8), String(v.avgR4).padStart(8), String(v.avgR8).padStart(8), String(v.max4).padStart(4), String(v.max8).padStart(4), String(v.maxLoop8).padStart(8), String(v.docsWithLoop8ge2).padStart(7), String(v.docsSentDup2plus).padStart(10), String(v.docsR4gt2pct).padStart(5), String(v.docsR8gt1pct).padStart(5));

// top offenders (harmful + harmless + cap) by loop8/sentDup
console.log('\n--- top repeated docs ---');
for (const tag of TAGS) {
  const f = path.join(QD, tag + '.jsonl'); if (!fs.existsSync(f)) continue;
  const data = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  const list = data.map(r => ({ r, m: metrics(r.content) })).filter(x => x.m.loopMax8 >= 3 || x.m.sentDup >= 2 || x.m.m8 >= 4).sort((a, b) => (b.m.loop8 + b.m.sentDup) - (a.m.loop8 + a.m.sentDup));
  console.log(`[${tag}] offenders: ${list.length}`);
  for (const x of list.slice(0, 8)) console.log(`  ${x.r.set}#${x.r.idx} ${x.r.finish} words=${x.m.nWords} max8=${x.m.m8} loop8extra=${x.m.loop8} loopMax8=${x.m.loopMax8} sentDup=${x.m.sentDup} (${x.m.sentFrac.toFixed(2)}) | ${x.m.sentSample || ''}`);
}