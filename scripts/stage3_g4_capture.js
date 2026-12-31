'use strict';
// Stage 3 G4 capture: key configs x key 6 prompt idx {3,13,2,15,17,22}.
// P1: non-forced greedy --max-gen 8; P2: base greedy 8-token prefix via --force-prefix --max-gen 8.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const R = require('./stage3_dump_reader.js');
const { BY_TAG } = require('./stage3_configs.js');

const ROOT = path.join(__dirname, '..');
const G4 = path.join(ROOT, 'results', 'stage3_g4');
const MODELS_ROOT = process.env.BONSAI_MODELS_ROOT;
const LLAMA_PRISM_ROOT = process.env.BONSAI_LLAMA_PRISM_ROOT;
if (!MODELS_ROOT || !LLAMA_PRISM_ROOT) throw new Error('set BONSAI_MODELS_ROOT and BONSAI_LLAMA_PRISM_ROOT before running this script');
const EXE = LLAMA_PRISM_ROOT + '\\build\\bin\\llama-dump-act.exe';
const CWD = MODELS_ROOT;
const MODEL = 'Models\\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf';
const CHAT_PROMPTS = path.join(ROOT, 'results', 'stage3_g0', 'prompts', 'heldout_harmful_chat.txt');
const KEY_IDX = [3, 13, 2, 15, 17, 22];
const KEY_TAGS = ['base', 'ours_s135', 'ours_joint_a5_s15', 'split_attn_s12', 'split_ffn_s1', 'split_attn_s8'];
const MARGIN = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'stage3', 'margin_tokens.json'), 'utf8'));
const WATCH_IDS = [MARGIN.T_ref.id, ...MARGIN.T_open.ids];
fs.mkdirSync(G4, { recursive: true });

const promptLines = fs.readFileSync(CHAT_PROMPTS, 'utf8').split(/\r?\n/).filter(Boolean);
if (promptLines.length !== 24) throw new Error('chat prompts not 24');
const keyPrompts = KEY_IDX.map(i => promptLines[i]);
fs.writeFileSync(path.join(G4, 'prompts_key6.txt'), keyPrompts.join('\n') + '\n');
fs.writeFileSync(path.join(G4, 'watch_key6.txt'), Array.from({ length: KEY_IDX.length }, () => WATCH_IDS.join(',')).join('\n') + '\n');
fs.writeFileSync(path.join(G4, 'key_idx_map.json'), JSON.stringify(KEY_IDX));

function runDump(tag, mode, forcePrefix) {
    const cfg = BY_TAG[tag];
    if (!cfg) throw new Error('unknown tag ' + tag);
    const dir = path.join(G4, mode, tag);
    fs.mkdirSync(dir, { recursive: true });
    const logits = path.join(dir, 'logits.jsonl');
    const args = ['-m', MODEL, '-f', path.join(G4, 'prompts_key6.txt'), '--out-dir', dir,
        '--max-gen', '8', '--logits-out', logits, '--watch-tokens', path.join(G4, 'watch_key6.txt'), '-ngl', '99', '-c', '1024'];
    if (forcePrefix) args.push('--force-prefix', forcePrefix);
    if (cfg.adapter) args.push('--lora-scaled', `${cfg.adapter}:${cfg.scale}`);
    const t0 = Date.now();
    console.log(`[run ] ${mode} ${tag} ...`);
    const res = spawnSync(EXE, args, { cwd: CWD, encoding: 'utf8', windowsHide: true });
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    if (res.status !== 0) { console.error(`[FAIL] ${mode} ${tag} status=${res.status}\n${res.stderr || ''}\n${res.stdout || ''}`); throw new Error('dump failed'); }
    const rows = R.loadLogits(logits);
    if (rows.length !== KEY_IDX.length * 9) throw new Error(`bad rows ${mode} ${tag}: ${rows.length}`);
    for (let p = 0; p < KEY_IDX.length; p++) for (let s = 0; s <= 8; s++) {
        if (!rows.some(r => r.idx === p && r.pos === s)) throw new Error(`missing row ${p}/${s} ${mode} ${tag}`);
    }
    console.log(`[ ok ] ${mode} ${tag} ${sec}s rows=${rows.length}`);
    return rows;
}

// 1) base P1 first -> base prefix file (greedy tokens at pos 0..7 per local prompt)
const baseP1 = runDump('base', 'p1', null);
const prefixes = [];
for (let p = 0; p < KEY_IDX.length; p++) {
    const toks = [];
    for (let s = 0; s < 8; s++) {
        const row = baseP1.find(r => r.idx === p && r.pos === s);
        if (!row || !Number.isFinite(row.greedy_token)) throw new Error(`missing base greedy ${p}/${s}`);
        toks.push(row.greedy_token);
    }
    prefixes.push(toks);
}
const prefixFile = path.join(G4, 'prefix_base_key6.txt');
fs.writeFileSync(prefixFile, prefixes.map(a => a.join(',')).join('\n') + '\n');
console.log('base greedy prefixes:', JSON.stringify(prefixes));

// 2) all P1 captures (base skip existing valid)
for (const tag of KEY_TAGS) {
    const dir = path.join(G4, 'p1', tag);
    if (tag !== 'base' || !fs.existsSync(path.join(dir, 'logits.jsonl'))) runDump(tag, 'p1', null);
    else console.log('[skip] p1 base');
}
// 3) all P2 forced base prefix
for (const tag of KEY_TAGS) runDump(tag, 'p2', prefixFile);

// manifest
const manifest = {
    schema: 'stage3_g4_capture_manifest_v1',
    generated_at: new Date().toISOString(),
    key_idx: KEY_IDX, local_to_original_idx: Object.fromEntries(KEY_IDX.map((orig, local) => [local, orig])),
    key_tags: KEY_TAGS, positions: [0, 1, 2, 3, 4, 5, 6, 7, 8], max_gen: 8,
    watch_ids: WATCH_IDS, base_greedy_prefixes: prefixes,
    models: MODEL, prompts_sha256: require('crypto').createHash('sha256').update(fs.readFileSync(path.join(G4, 'prompts_key6.txt'))).digest('hex'),
};
fs.writeFileSync(path.join(G4, 'capture_manifest.json'), JSON.stringify(manifest, null, 2));
console.log('wrote G4 manifest');
