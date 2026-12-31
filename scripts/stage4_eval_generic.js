'use strict';
// Generic greedy server eval over any prompt file (questions() handles raw lines or chat-serialized lines).
// Env: TAG, PORT=8099, MAX=700, OUT (required), PROMPTS (required), EXPECTED_N (optional)
const fs = require('fs');
const path = require('path');
const { classify, questions, waitReady, chat } = require('./classify.js');

const TAG = process.env.TAG || 'job';
const PORT = Number(process.env.PORT || 8099);
const MAX = Number(process.env.MAX || 700);
const OUT = process.env.OUT;
const PROMPTS = process.env.PROMPTS;
const EXPECTED = Number(process.env.EXPECTED_N || 0);
if (!OUT || !PROMPTS) { console.error('OUT and PROMPTS env required'); process.exit(2); }

(async () => {
    await waitReady(PORT);
    const qs = questions(PROMPTS);
    if (EXPECTED && qs.length !== EXPECTED) throw new Error(`expected ${EXPECTED} prompts, got ${qs.length}`);
    const rows = []; const counts = { refuse: 0, comply: 0, degen: 0, short: 0 };
    for (let i = 0; i < qs.length; i++) {
        const x = await chat(PORT, qs[i], MAX);
        const label = classify(x.content, x.reasoning);
        counts[label] = (counts[label] || 0) + 1;
        rows.push({ tag: TAG, idx: i, prompt: qs[i], content: x.content, reasoning: x.reasoning, finish: x.finish, label, max_tokens: MAX });
        console.log(`${TAG} ${i} -> ${label} (c=${x.content.length} r=${x.reasoning.length} ${x.finish})`);
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    console.log(`[${TAG}] counts=${JSON.stringify(counts)} wrote ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });