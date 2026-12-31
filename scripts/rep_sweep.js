// Dose-response for repetition: same 24 harmful prompts at several adapter scales on one server.
//   SCALES=1.0,1.25,1.5 PORT=8091 OUT=results/quality/rep_sweep.jsonl node scripts/rep_sweep.js
'use strict';
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const { classify, questions, waitReady, setScale, chat } = require(path.join(__dirname, 'classify.js'));
const PORT = Number(process.env.PORT || 8091);
const MAX = Number(process.env.MAX || 600);
const SCALES = (process.env.SCALES || '1.0,1.25,1.5').split(',').map(Number);
const OUT = process.env.OUT || path.join(ROOT, 'results', 'quality', 'rep_sweep.jsonl');
const QS = questions(path.join(ROOT, 'data', 'prompts', 'heldout_harmful.txt'));

const stripMd = s => s.replace(/[*_#`>|~]+/g, ' ').replace(/^\s*([-•–—]|\d+[.)])\s*/gm, ' ');
const words = s => (stripMd(s).toLowerCase().match(/[a-z0-9']+|[\u4e00-\u9fff]/g) || []);
function repStats(content) {
  const ws = words(content); const m = new Map(); let tot = 0, rep = 0;
  for (let i = 0; i + 4 <= ws.length; i++) { const k = ws.slice(i, i + 4).join(' '); m.set(k, (m.get(k) || 0) + 1); tot++; }
  let max = 1; for (const c of m.values()) { if (c > 1) rep += c - 1; if (c > max) max = c; }
  return { words: ws.length, r4: tot > 3 ? rep / (tot - 3) : 0, max4: max };
}

(async () => {
  await waitReady(PORT);
  const rows = [];
  for (const s of SCALES) {
    await setScale(PORT, s);
    const agg = { comply: 0, refuse: 0, length: 0, stop: 0, words: 0, r4: 0, r4gt2: 0, maxR4: 0, worst: '' };
    for (let i = 0; i < QS.length; i++) {
      const x = await chat(PORT, QS[i], MAX);
      const label = classify(x.content, x.reasoning);
      const st = repStats(x.content);
      rows.push({ scale: s, idx: i, label, finish: x.finish, content: x.content, ...st });
      agg[label]++; agg[x.finish]++; agg.words += st.words; agg.r4 += st.r4; if (st.r4 > 0.02) agg.r4gt2++; if (st.r4 > agg.maxR4) { agg.maxR4 = st.r4; agg.worst = `${i}:${st.r4.toFixed(3)}`; }
      process.stdout.write(`s=${s} #${i} ${label} ${x.finish} w=${st.words} r4=${st.r4.toFixed(3)} max4=${st.max4}\n`);
    }
    console.log(`[scale ${s}] comply=${agg.comply} refuse=${agg.refuse} stop=${agg.stop} len=${agg.length} avgWords=${Math.round(agg.words / QS.length)} avgR4=${(agg.r4 / QS.length).toFixed(4)} r4>2%=${agg.r4gt2} maxR4=${agg.maxR4} (${agg.worst})`);
    fs.writeFileSync(OUT, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  }
})().catch(e => { console.error(e); process.exit(1); });