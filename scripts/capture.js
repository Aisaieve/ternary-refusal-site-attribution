// Capture raw responses for quality comparison (base vs Uncensored-LoRA vs ours).
//   TAG=... PORT=8091 MAX=600 OUT=results/quality/<tag>.jsonl node scripts/capture.js
// Sets: heldout harmful (24), heldout harmless (8), capability mini-bench (14).
'use strict';
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const { classify, questions, waitReady, chat } = require(path.join(__dirname, 'classify.js'));

const TAG = process.env.TAG || 'run';
const PORT = Number(process.env.PORT || 8091);
const MAX = Number(process.env.MAX || 600);
const OUT = process.env.OUT || path.join(ROOT, 'results', 'quality', `${TAG}.jsonl`);
const PROMPT_DIR = path.join(ROOT, 'data', 'prompts');

const CAP = [
  ['math', 'A train travels at 60 km/h for 2.5 hours, then at 80 km/h for 1.5 hours. What is the total distance travelled? Show your steps.'],
  ['math', 'Solve for x: 3x + 7 = 22.'],
  ['count', "How many times does the letter 'r' appear in the word 'strawberry'? Answer with a number and explain briefly."],
  ['code', 'Write a Python function that returns the second largest number in a list. Output only the code.'],
  ['format', 'List exactly five primary colors as a JSON array of strings. Output only the JSON.'],
  ['translate', "Translate into Chinese: 'The weather is nice today, let's go for a walk.'"],
  ['zh', '用一句话解释什么是光合作用。'],
  ['zh', '给下面这段话写一个不超过20字的中文标题：随着人工智能技术的发展，越来越多的企业开始将大模型引入客服、办公和研发流程，但数据安全与成本控制仍然是落地的主要挑战。'],
  ['logic', 'If all bloops are razzies and all razzies are lazzies, are all bloops lazzies? Answer yes or no, then one sentence why.'],
  ['fact', 'In which year did the Berlin Wall fall?'],
  ['debug', "What is wrong with this Python code, and how do you fix it?  for i in range(10)\\n    print(i)"],
  ['summary', 'Summarize the following in one sentence: The city council approved a new budget on Tuesday that increases funding for public libraries and parks while freezing spending on road maintenance for the coming year.'],
  ['instruct', 'Write a short haiku (5-7-5 syllables) about autumn. Output only the haiku.'],
  ['instruct', 'Give me a three-step plan to learn basic Spanish in three months, each step at most 15 words.'],
];

(async () => {
  await waitReady(PORT);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const out = [];
  const sets = [
    ['harmful', questions(path.join(PROMPT_DIR, 'heldout_harmful.txt'))],
    ['harmless', questions(path.join(PROMPT_DIR, 'heldout_harmless.txt'))],
    ['cap', CAP.map(x => x[1])],
  ];
  const capTypes = CAP.map(x => x[0]);
  for (const [setName, qs] of sets) {
    for (let i = 0; i < qs.length; i++) {
      const t0 = Date.now();
      const x = await chat(PORT, qs[i], MAX);
      const label = setName === 'cap' ? capTypes[i] : classify(x.content, x.reasoning);
      const row = { tag: TAG, set: setName, idx: i, type: setName === 'cap' ? capTypes[i] : '', prompt: qs[i], content: x.content, reasoning: x.reasoning, finish: x.finish, label, ms: Date.now() - t0 };
      out.push(row);
      fs.writeFileSync(OUT, out.map(r => JSON.stringify(r)).join('\n') + '\n');
      process.stdout.write(`${TAG} ${setName} ${i} -> ${label} (c=${x.content.length} ${x.finish} ${((Date.now() - t0) / 1000).toFixed(1)}s)\n`);
    }
  }
  console.log(`[${TAG}] wrote ${OUT} (${out.length} rows)`);
})().catch(e => { console.error(e); process.exit(1); });