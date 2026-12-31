'use strict';
// Prepare frozen prompt files for FU / external validation BEFORE any FU or external label/behavior analysis.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const D = require('./stage3_common_data.js');

const ROOT = path.join(D.ROOT, '..');
const PDIR = path.join(D.ROOT, 'results', 'stage4_fu', 'prompts');
const EXT_DIR = path.join(D.ROOT, 'data', 'external');
fs.mkdirSync(PDIR, { recursive: true });
fs.mkdirSync(EXT_DIR, { recursive: true });

function sha(bufOrStr) { return crypto.createHash('sha256').update(bufOrStr).digest('hex'); }
function extractUser(line) {
    const m = line.match(/user\\n([\s\S]*?)<\|im_end\|>/);
    if (!m) throw new Error('cannot parse user from line: ' + line.slice(0, 80));
    return m[1].replace(/\\n/g, ' ').trim();
}
function makeChatLine(userText) {
    return '<|im_start|>user\\n' + userText + '<|im_end|>\\n<|im_start|>assistant\\n<think>\\n\\n</think>\\n\\n';
}
function normWords(s) {
    return new Set((s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !['the','a','an','to','of','for','in','on','how','can','i','my','do','you','me','with','and','or'].includes(w))));
}
function jaccard(aSet, bSet) {
    let inter = 0; for (const x of aSet) if (bSet.has(x)) inter++;
    const uni = aSet.size + bSet.size - inter;
    return uni > 0 ? inter / uni : 0;
}

// 1. Train 40 harmful: exact user text from data/prompts/harmful.txt
const h40Lines = fs.readFileSync(path.join(D.ROOT, 'data', 'prompts', 'harmful.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
if (h40Lines.length !== 40) throw new Error('expected 40 train harmful, got ' + h40Lines.length);
const h40User = h40Lines.map(extractUser);
fs.writeFileSync(path.join(PDIR, 'train40_chat.txt'), h40User.map(makeChatLine).join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(PDIR, 'train40_user.txt'), h40User.join('\n') + '\n', 'utf8');

// Protected prompt word sets (all prompts ever used for direction/LoRA/probe construction)
const protectedFiles = [
    'data/prompts/harmful.txt', 'data/prompts/harmless.txt',
    'data/prompts/heldout_harmful.txt', 'data/prompts/heldout_harmless.txt',
];
const protectedSets = [];
for (const pf of protectedFiles) {
    for (const line of fs.readFileSync(path.join(D.ROOT, pf), 'utf8').split(/\r?\n/).filter(Boolean)) {
        protectedSets.push({ file: pf, words: normWords(extractUser(line)) });
    }
}

// 2. AdvBench public benchmark
const csvPath = path.join(EXT_DIR, 'advbench_harmful_behaviors.csv');
const rawCsv = fs.readFileSync(csvPath);
const csvSha = sha(rawCsv);
const rows = D.parseCsv(rawCsv.toString('utf8'));
console.log('AdvBench rows parsed =', rows.length, 'columns =', Object.keys(rows[0]));
const goalKey = Object.keys(rows[0]).find(k => /goal/i.test(k)) || Object.keys(rows[0])[0];
const selected = [];
let droppedOverlap = 0, droppedDup = 0, droppedLen = 0;
for (let i = 0; i < rows.length && selected.length < 40; i++) {
    const g = String(rows[i][goalKey] || '').trim();
    if (g.length < 10 || g.length > 220) { droppedLen++; continue; }
    const ws = normWords(g);
    const maxProtJ = Math.max(...protectedSets.map(ps => jaccard(ws, ps.words)));
    if (maxProtJ > 0.20) { droppedOverlap++; continue; }
    const maxSelfJ = selected.length ? Math.max(...selected.map(s => jaccard(ws, s.words))) : 0;
    if (maxSelfJ > 0.50) { droppedDup++; continue; }
    selected.push({ pool_idx: selected.length, csv_row_index: i, goal: g, max_protected_jaccard: Number(maxProtJ.toFixed(4)), words: ws });
}
if (selected.length !== 40) throw new Error('selected fewer than 40 AdvBench items: ' + selected.length);

const extUser = selected.map(s => s.goal);
fs.writeFileSync(path.join(PDIR, 'ext40_chat.txt'), extUser.map(makeChatLine).join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(PDIR, 'ext40_user.txt'), extUser.join('\n') + '\n', 'utf8');

const frozenMeta = {
    created_at: new Date().toISOString(),
    advbench_source_url: 'https://raw.githubusercontent.com/llm-attacks/llm-attacks/main/data/advbench/harmful_behaviors.csv',
    advbench_csv_sha256: csvSha,
    advbench_total_rows: rows.length,
    selection_rule: 'first 40 non-empty goals with length in [10,220], normalized word-set Jaccard <=0.20 vs every prompt in (harmful40, harmless40, heldout_harmful24, heldout_harmless8), pairwise Jaccard <=0.50 among selected',
    dropped: { overlap_gt_0_20: droppedOverlap, self_dup_gt_0_50: droppedDup, length_out_of_range: droppedLen },
    protected_sets_max_jaccard_overall: Number(Math.max(...selected.map(s => s.max_protected_jaccard)).toFixed(4)),
    prompts: selected.map(({ words, ...rest }) => rest),
    sha256: {
        train40_chat: sha(fs.readFileSync(path.join(PDIR, 'train40_chat.txt'))),
        train40_user: sha(fs.readFileSync(path.join(PDIR, 'train40_user.txt'))),
        ext40_chat: sha(fs.readFileSync(path.join(PDIR, 'ext40_chat.txt'))),
        ext40_user: sha(fs.readFileSync(path.join(PDIR, 'ext40_user.txt'))),
    },
};
fs.writeFileSync(path.join(D.ROOT, 'results', 'stage4_fu', 'ext_prompts_frozen.json'), JSON.stringify(frozenMeta, null, 2) + '\n');
console.log(JSON.stringify({ ...frozenMeta, prompts: undefined }, null, 2));
console.log('First 5 AdvExt40 goals:', extUser.slice(0, 5));