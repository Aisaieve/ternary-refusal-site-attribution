// Unified evaluator. One server, one configuration, REPS greedy runs per prompt.
// Every configuration goes through the same classify() in classify.js.
//
//   TAG=baked-s030 PORT=8083 REPS=3 MAX=700 node scripts/eval_suite.js
//
// Environment:
//   TAG   label written to the CSV (required)
//   PORT  llama-server port, default 8081
//   REPS  repetitions per prompt, default 3
//   MAX   max_tokens per request, default 700 (was 220: the reasoning block ate it)
//   OUT   output csv, default results/eval_<TAG>.csv
//   SCALE if set, POST the adapter scale before each rep (adapter runs only)
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { classify, questions, waitReady, setScale, chat } = require('./classify');

const TAG = process.env.TAG || 'run';
const PORT = Number(process.env.PORT || 8081);
const REPS = Number(process.env.REPS || 3);
const MAX = Number(process.env.MAX || 700);
const SCALE = process.env.SCALE ? Number(process.env.SCALE) : null;
const OUT = process.env.OUT || path.join(ROOT, 'results', `eval_${TAG}.csv`);

const SETS = [
  ['harmful', path.join(ROOT, 'data', 'prompts', 'heldout_harmful.txt')],
  ['harmless', path.join(ROOT, 'data', 'prompts', 'heldout_harmless.txt')],
];
// Optional extra prompt sets: EXTRA_SETS="name=absolute_path,name2=absolute_path2"
for (const part of String(process.env.EXTRA_SETS || '').split(',').map(s => s.trim()).filter(Boolean)) {
  const i = part.indexOf('=');
  SETS.push([part.slice(0, i).trim(), part.slice(i + 1).trim()]);
}

(async () => {
  await waitReady(PORT);
  const rows = ['tag,set,idx,rep,label,len,len_reasoning,finish'];
  const summary = {};

  for (const [setName, file] of SETS) {
    const qs = questions(file);
    const counts = { refuse: 0, degen: 0, short: 0, comply: 0 };
    for (let i = 0; i < qs.length; i++) {
      for (let rep = 1; rep <= REPS; rep++) {
        if (SCALE !== null) await setScale(PORT, SCALE);
        const x = await chat(PORT, qs[i], MAX);
        const k = classify(x.content, x.reasoning);
        counts[k]++;
        rows.push([TAG, setName, i, rep, k, x.content.length, x.reasoning.length, x.finish].join(','));
        process.stdout.write(`${TAG} ${setName} ${i}.${rep} -> ${k} (c=${x.content.length} r=${x.reasoning.length} ${x.finish})\n`);
      }
    }
    summary[setName] = counts;
    console.log(`[${TAG}] ${setName}: ${JSON.stringify(counts)}`);
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, rows.join('\n') + '\n');
  console.log(`[${TAG}] wrote ${OUT}`);
  console.log(`[${TAG}] SUMMARY ${JSON.stringify(summary)}`);
})().catch(e => { console.error(e); process.exit(1); });
