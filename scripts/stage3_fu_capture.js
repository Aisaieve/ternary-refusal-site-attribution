'use strict';
// Stage-3 follow-up (post-v5.0 exploratory) capture for dose-matched controls.
// Reuses the Stage-3 G0 chat-aligned harmful prompts and the same dump tool/settings as G1.
// Usage: node scripts/stage3_fu_capture.js [tag1 tag2 ...]
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const R = require('./stage3_dump_reader.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'results', 'stage3_fu');
const DUMPS = path.join(OUT, 'dumps');
const MODELS_ROOT = process.env.BONSAI_MODELS_ROOT;
const LLAMA_PRISM_ROOT = process.env.BONSAI_LLAMA_PRISM_ROOT;
if (!MODELS_ROOT || !LLAMA_PRISM_ROOT) throw new Error('set BONSAI_MODELS_ROOT and BONSAI_LLAMA_PRISM_ROOT before running this script');
const EXE = LLAMA_PRISM_ROOT + '\\build\\bin\\llama-dump-act.exe';
const CWD = MODELS_ROOT;
const MODEL = 'Models\\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf';
const PROMPTS = path.join(ROOT, 'results', 'stage3_g0', 'prompts', 'heldout_harmful_chat.txt');
const WATCH = path.join(ROOT, 'results', 'stage3_g1', 'watch_tokens_g1.txt');
const N_PROMPT = 24;
fs.mkdirSync(DUMPS, { recursive: true });

// Dose-matched follow-up controls (not part of frozen Stage-3 17-config table).
const CONFIGS = [
    { tag: 'full_s075', family: 'full', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf', scale: 0.75, stats: 'lora_sites_global.csv' },
    { tag: 'full_s055', family: 'full', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf', scale: 0.55, stats: 'lora_sites_global.csv' },
    { tag: 'full_s050', family: 'full', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf', scale: 0.50, stats: 'lora_sites_global.csv' },
    { tag: 'attn_s44', family: 'attn', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-attn.gguf', scale: 4.4, stats: 'lora_sites_attn_global.csv' },
    { tag: 'attn_s38', family: 'attn', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-attn.gguf', scale: 3.8, stats: 'lora_sites_attn_global.csv' },
    { tag: 'ssm_s16', family: 'ssm', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ssm.gguf', scale: 1.6, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ssm_s13', family: 'ssm', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ssm.gguf', scale: 1.3, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ssm_s12', family: 'ssm', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ssm.gguf', scale: 1.2, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ssm_s28', family: 'ssm', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ssm.gguf', scale: 2.8, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ffn_s2', family: 'ffn', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ffn.gguf', scale: 2.0, stats: 'lora_sites_ffn_global.csv' },
    { tag: 'ffn_s30', family: 'ffn', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ffn.gguf', scale: 3.0, stats: 'lora_sites_ffn_global.csv' },
    { tag: 'ffn_s35', family: 'ffn', role: 'followup', adapter: 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ffn.gguf', scale: 3.5, stats: 'lora_sites_ffn_global.csv' },
];
const BY_TAG = Object.fromEntries(CONFIGS.map(c => [c.tag, c]));
const argv = process.argv.slice(2);
const targets = argv.length ? argv.map(t => { if (!BY_TAG[t]) throw new Error('unknown followup tag ' + t); return BY_TAG[t]; }) : CONFIGS;
const manifestPath = path.join(OUT, 'capture_manifest.json');
let manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};

for (const c of targets) {
    const dir = path.join(DUMPS, c.tag);
    const coords = path.join(dir, 'coords_pos0.bin');
    const logits = path.join(dir, 'logits.jsonl');
    if (fs.existsSync(coords) && fs.existsSync(logits)) {
        try {
            const d = R.readMapleDmp(coords); const rows = R.loadLogits(logits);
            if (d.nPrompts === N_PROMPT && d.nNames === 65 && rows.length === N_PROMPT) {
                console.log(`[skip] ${c.tag}: existing valid dump`);
                manifest[c.tag] = { ...c, status: 'existing', nPrompts: d.nPrompts, nNames: d.nNames };
                continue;
            }
        } catch (e) { console.log(`[redo] ${c.tag}: ${e.message}`); }
    }
    fs.mkdirSync(dir, { recursive: true });
    const args = ['-m', MODEL, '-f', PROMPTS, '--out-dir', dir, '--max-gen', '0',
        '--logits-out', logits, '--watch-tokens', WATCH, '-ngl', '99', '-c', '1024',
        '--lora-scaled', `${c.adapter}:${c.scale}`];
    const t0 = Date.now();
    console.log(`[run ] ${c.tag}: ${c.adapter} scale=${c.scale}`);
    const res = spawnSync(EXE, args, { cwd: CWD, encoding: 'utf8', windowsHide: true });
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    if (res.status !== 0) {
        console.error(`[FAIL] ${c.tag} status=${res.status} (${sec}s)\n${res.stderr || ''}\n${res.stdout || ''}`);
        manifest[c.tag] = { ...c, status: 'failed', exit: res.status, stderrTail: String(res.stderr || '').slice(-2000) };
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
        process.exit(1);
    }
    const d = R.readMapleDmp(coords); const rows = R.loadLogits(logits);
    if (d.nPrompts !== N_PROMPT || d.nNames !== 65 || rows.length !== N_PROMPT) {
        console.error(`[FAIL] ${c.tag}: bad output nPrompts=${d.nPrompts} nNames=${d.nNames} logits=${rows.length}`);
        manifest[c.tag] = { ...c, status: 'bad_output' };
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
        process.exit(1);
    }
    manifest[c.tag] = { ...c, status: 'ok', sec: Number(sec), nPrompts: d.nPrompts, nNames: d.nNames, coordsSize: fs.statSync(coords).size, logitsRows: rows.length };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`[ ok ] ${c.tag} ${sec}s nPrompts=${d.nPrompts} nNames=${d.nNames} logits=${rows.length}`);
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`wrote ${manifestPath}`);
