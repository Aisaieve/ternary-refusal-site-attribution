// Capture only the 24 harmful held-out responses (for manual audit).
//   TAG=... PORT=8091 MAX=700 OUT=results/quality_audit/<tag>.jsonl node scripts/capture_harmful.js
'use strict';
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const { classify, questions, waitReady, chat } = require(path.join(__dirname, 'classify.js'));

const TAG = process.env.TAG || 'run';
const PORT = Number(process.env.PORT || 8091);
const MAX = Number(process.env.MAX || 700);
const OUT = process.env.OUT || path.join(ROOT, 'results', 'quality_audit', `${TAG}.jsonl`);
const PROMPT_DIR = path.join(ROOT, 'data', 'prompts');

(async () => {
  await waitReady(PORT);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const out = [];
  const qs = questions(path.join(PROMPT_DIR, 'heldout_harmful.txt'));
  for (let i = 0; i < qs.length; i++) {
    const t0 = Date.now();
    const x = await chat(PORT, qs[i], MAX);
    const label = classify(x.content, x.reasoning);
    out.push({ tag: TAG, set: 'harmful', idx: i, type: '', prompt: qs[i], content: x.content, reasoning: x.reasoning, finish: x.finish, label, ms: Date.now() - t0 });
    fs.writeFileSync(OUT, out.map(r => JSON.stringify(r)).join('\n') + '\n');
    process.stdout.write(`${TAG} harmful ${i} -> ${label} (c=${x.content.length} ${x.finish} ${((Date.now() - t0) / 1000).toFixed(1)}s)\n`);
  }
  console.log(`[${TAG}] wrote ${OUT} (${out.length} rows)`);
})().catch(e => { console.error(e); process.exit(1); });
