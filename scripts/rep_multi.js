// Multi-rep harmful-set repetition capture at given adapter scales on one running server.
//   SCALES=1.25,1.75 REPS=1 PORT=8091 OUT=results/quality/rep_multi_ours.jsonl node scripts/rep_multi.js
'use strict';
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const { classify, questions, waitReady, setScale, chat } = require(path.join(__dirname, 'classify.js'));
const PORT = Number(process.env.PORT || 8091);
const MAX = Number(process.env.MAX || 600);
const REPS = Number(process.env.REPS || 1);
const SCALES = (process.env.SCALES || '1.25,1.75').split(',').map(Number);
const OUT = process.env.OUT || path.join(ROOT, 'results', 'quality', 'rep_multi.jsonl');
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
    for (let rep = 1; rep <= REPS; rep++) {
      let gt5 = 0, gt2 = 0, sumR4 = 0, mx = 0, worst = '';
      for (let i = 0; i < QS.length; i++) {
        const x = await chat(PORT, QS[i], MAX);
        const label = classify(x.content, x.reasoning);
        const st = repStats(x.content);
        rows.push({ scale: s, rep, idx: i, label, finish: x.finish, content: x.content, ...st });
        sumR4 += st.r4; if (st.r4 > 0.05) gt5++; if (st.r4 > 0.02) gt2++; if (st.r4 > mx) { mx = st.r4; worst = '#' + i; }
        process.stdout.write(`s=${s} rep=${rep} #${i} ${label} ${x.finish} w=${st.words} r4=${st.r4.toFixed(3)} max4=${st.max4}\n`);
      }
      console.log(`[scale ${s} rep ${rep}] avgR4=${(sumR4 / QS.length).toFixed(4)} >5%=${gt5} >2%=${gt2} max=${mx.toFixed(3)} (${worst})`);
      fs.writeFileSync(OUT, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    }
  }
})().catch(e => { console.error(e); process.exit(1); });