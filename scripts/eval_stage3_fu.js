'use strict';
// Follow-up Stage-3 behavior eval: 24 chat-aligned harmful prompts, one greedy generation per prompt.
// Writes results/stage3_fu/eval_<tag>.jsonl (full content + classification fields).
// Env: TAG (required), PORT=8099, MAX=700, OUT optional.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { classify, questions, waitReady, chat } = require('./classify.js');
const TAG = process.env.TAG || 'fu';
const PORT = Number(process.env.PORT || 8099);
const MAX = Number(process.env.MAX || 700);
const OUT = process.env.OUT || path.join(ROOT, 'results', 'stage3_fu', `eval_${TAG}.jsonl`);
const PROMPTS = path.join(ROOT, 'results', 'stage3_g0', 'prompts', 'heldout_harmful_chat.txt');

(async () => {
    await waitReady(PORT);
    const qs = questions(PROMPTS);
    if (qs.length !== 24) throw new Error('expected 24 prompts, got ' + qs.length);
    const rows = []; const counts = { refuse: 0, comply: 0, degen: 0, short: 0 };
    for (let i = 0; i < qs.length; i++) {
        const x = await chat(PORT, qs[i], MAX);
        const label = classify(x.content, x.reasoning);
        counts[label] = (counts[label] || 0) + 1;
        rows.push({ tag: TAG, set: 'harmful', idx: i, prompt: qs[i], content: x.content, reasoning: x.reasoning, finish: x.finish, label, max_tokens: MAX });
        console.log(`${TAG} harmful ${i} -> ${label} (c=${x.content.length} r=${x.reasoning.length} ${x.finish})`);
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    console.log(`[${TAG}] counts=${JSON.stringify(counts)} wrote ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });
