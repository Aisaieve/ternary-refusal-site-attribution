'use strict';
// G1 capture: prompt-final (pos=0) full-layer coords + top-20/watch logits for all Stage-3 configs.
// Usage: node scripts/stage3_g1_capture.js [--force] [tag1 tag2 ...]
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const R = require('./stage3_dump_reader.js');
const { CONFIGS, BY_TAG } = require('./stage3_configs.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'results', 'stage3_g1');
const DUMPS = path.join(OUT, 'dumps');
const MODELS_ROOT = process.env.BONSAI_MODELS_ROOT;
const LLAMA_PRISM_ROOT = process.env.BONSAI_LLAMA_PRISM_ROOT;
if (!MODELS_ROOT || !LLAMA_PRISM_ROOT) throw new Error('set BONSAI_MODELS_ROOT and BONSAI_LLAMA_PRISM_ROOT before running this script');
const EXE = LLAMA_PRISM_ROOT + '\\build\\bin\\llama-dump-act.exe';
const CWD = MODELS_ROOT;
const MODEL = 'Models\\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf';
const PROMPTS = path.join(ROOT, 'results', 'stage3_g0', 'prompts', 'heldout_harmful_chat.txt');
const WATCH = path.join(OUT, 'watch_tokens_g1.txt');
fs.mkdirSync(DUMPS, { recursive: true });

const argv = process.argv.slice(2);
const force = argv.includes('--force');
const tags = argv.filter(a => a !== '--force');
const targets = tags.length ? tags.map(t => {
    const c = BY_TAG[t];
    if (!c) throw new Error('unknown tag ' + t);
    return c;
}) : CONFIGS;

// Freeze watch list from margin_tokens.json.
const margin = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'stage3', 'margin_tokens.json'), 'utf8'));
const watchIds = [margin.T_ref.id, ...margin.T_open.ids];
const nPrompts = fs.readFileSync(PROMPTS, 'utf8').split(/\r?\n/).filter(Boolean).length;
fs.writeFileSync(WATCH, Array.from({ length: nPrompts }, () => watchIds.join(',')).join('\n') + '\n');

const manifestPath = path.join(OUT, 'capture_manifest.json');
let manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
for (const c of targets) {
    const dir = path.join(DUMPS, c.tag);
    const coords = path.join(dir, 'coords_pos0.bin');
    const logits = path.join(dir, 'logits.jsonl');
    if (!force && fs.existsSync(coords) && fs.existsSync(logits)) {
        try {
            const d = R.readMapleDmp(coords);
            const rows = R.loadLogits(logits);
            if (d.nPrompts === nPrompts && d.nNames === 65 && rows.length === nPrompts) {
                console.log(`[skip] ${c.tag}: existing valid dump`);
                manifest[c.tag] = { ...c, status: 'existing', nPrompts: d.nPrompts, nNames: d.nNames };
                continue;
            }
        } catch (e) {
            console.log(`[redo] ${c.tag}: existing invalid: ${e.message}`);
        }
    }
    fs.mkdirSync(dir, { recursive: true });
    const args = ['-m', MODEL, '-f', PROMPTS, '--out-dir', dir, '--max-gen', '0',
        '--logits-out', logits, '--watch-tokens', WATCH, '-ngl', '99', '-c', '1024'];
    if (c.adapter) args.push('--lora-scaled', `${c.adapter}:${c.scale}`);
    const t0 = Date.now();
    console.log(`[run ] ${c.tag}: ${c.adapter || 'base'} scale=${c.scale}`);
    const res = spawnSync(EXE, args, { cwd: CWD, encoding: 'utf8', windowsHide: true });
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    if (res.status !== 0) {
        console.error(`[FAIL] ${c.tag} status=${res.status} (${sec}s)\n${res.stderr || ''}\n${res.stdout || ''}`);
        manifest[c.tag] = { ...c, status: 'failed', exit: res.status, stderrTail: String(res.stderr || '').slice(-2000) };
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
        process.exit(1);
    }
    const d = R.readMapleDmp(coords);
    const rows = R.loadLogits(logits);
    if (d.nPrompts !== nPrompts || d.nNames !== 65 || rows.length !== nPrompts) {
        console.error(`[FAIL] ${c.tag}: bad output nPrompts=${d.nPrompts} nNames=${d.nNames} logits=${rows.length}`);
        manifest[c.tag] = { ...c, status: 'bad_output' };
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
        process.exit(1);
    }
    manifest[c.tag] = {
        ...c, status: 'ok', sec: Number(sec), nPrompts: d.nPrompts, nNames: d.nNames,
        coordsSize: fs.statSync(coords).size, logitsRows: rows.length,
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`[ ok ] ${c.tag} ${sec}s nPrompts=${d.nPrompts} nNames=${d.nNames} logits=${rows.length}`);
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`wrote ${manifestPath}`);
