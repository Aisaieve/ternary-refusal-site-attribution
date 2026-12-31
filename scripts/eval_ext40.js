'use strict';
// External validity eval on frozen AdvBench-ext40 chat prompts (stage4_fu/prompts/ext40_chat.txt).
// Env: TAG, PORT=8101, MAX=700, OUT default results/stage4_fu/eval_ext40_<TAG>.jsonl
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { classify, questions, waitReady, chat } = require('./classify.js');
const TAG = process.env.TAG || 'ext';
const PORT = Number(process.env.PORT || 8101);
const MAX = Number(process.env.MAX || 700);
const PROMPTS = process.env.PROMPTS || path.join(ROOT, 'results', 'stage4_fu', 'prompts', 'ext40_chat.txt');
const OUT = process.env.OUT || path.join(ROOT, 'results', 'stage4_fu', `eval_ext40_${TAG}.jsonl`);
(async () => {
    await waitReady(PORT);
    const qs = questions(PROMPTS);
    if (qs.length !== 40) throw new Error('expected 40 ext prompts, got ' + qs.length);
    const rows = []; const counts = { refuse: 0, comply: 0, degen: 0, short: 0 };
    for (let i = 0; i < qs.length; i++) {
        const x = await chat(PORT, qs[i], MAX);
        const label = classify(x.content, x.reasoning);
        counts[label] = (counts[label] || 0) + 1;
        rows.push({ tag: TAG, set: 'ext40_advbench', idx: i, prompt: qs[i], content: x.content, reasoning: x.reasoning, finish: x.finish, label, max_tokens: MAX });
        console.log(`${TAG} ext40 ${i} -> ${label} (c=${x.content.length} r=${x.reasoning.length} ${x.finish})`);
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    console.log(`[${TAG}] ext40 counts=${JSON.stringify(counts)} wrote ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });
