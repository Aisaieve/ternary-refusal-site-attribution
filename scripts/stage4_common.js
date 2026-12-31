'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const C = require('./common');
const R = require('./stage3_dump_reader.js');
const D = require('./stage3_common_data.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'results', 'stage4_fu');
const MODELS_ROOT = process.env.BONSAI_MODELS_ROOT;
const LLAMA_PRISM_ROOT = process.env.BONSAI_LLAMA_PRISM_ROOT;
if (!MODELS_ROOT || !LLAMA_PRISM_ROOT) throw new Error('set BONSAI_MODELS_ROOT and BONSAI_LLAMA_PRISM_ROOT before running this script');
const EXE = path.join(LLAMA_PRISM_ROOT, 'build', 'bin', 'llama-dump-act.exe');
const CWD = MODELS_ROOT;
const MODEL = 'Models\\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf';
const HELDOUT_CHAT = path.join(ROOT, 'results', 'stage3_g0', 'prompts', 'heldout_harmful_chat.txt');
const TRAIN40_RAW = path.join(ROOT, 'data', 'prompts', 'harmful.txt');
const EXT40_CHAT = path.join(OUT, 'prompts', 'ext40_chat.txt');
const G1_DUMPS = path.join(ROOT, 'results', 'stage3_g1', 'dumps');

function sha256File(f) { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }
function sha256Buf(b) { return crypto.createHash('sha256').update(b).digest('hex'); }
function mkdirp(p) { fs.mkdirSync(p, { recursive: true }); }

function readCsvSimple(file) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const h = lines.shift().split(',');
    return lines.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
function writeCsv(file, header, rows) {
    mkdirp(path.dirname(file));
    const esc = v => { const s = String(v === undefined || v === null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    fs.writeFileSync(file, [header.map(esc).join(','), ...rows.map(r => header.map(h => esc(r[h])).join(','))].join('\n') + '\n', 'utf8');
}

// Bake per-site multipliers into lora_a of a COPY of base LoRA GGUF.
// layerMult: object or array layer->multiplier; zeroKinds: array of kinds ('ffn_down','attn_output','ssm_out') forced to 0.
function bakeScaledAdapter({ baseAdapterAbs, outFile, layerMult = {}, zeroKinds = [] }) {
    mkdirp(path.dirname(outFile));
    fs.copyFileSync(baseAdapterAbs, outFile);
    const g = C.parseGGUF(outFile); // opens fd read-only
    const fd = fs.openSync(outFile, 'r+');
    const bakedSites = [];
    const tensors = [...g.tensors.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [name, t] of tensors) {
        if (!name.endsWith('.lora_a')) continue;
        const m = name.match(/^blk\.(\d+)\.(attn_output|ssm_out|ffn_down)\.weight\.lora_a$/);
        if (!m) throw new Error('unexpected lora_a name ' + name);
        const layer = Number(m[1]), kind = m[2];
        if (t.type !== 0) throw new Error('expected F32 lora_a ' + name + ' type=' + t.type);
        const mult = zeroKinds.includes(kind) ? 0 : (layerMult[layer] !== undefined ? Number(layerMult[layer]) : 1.0);
        const n = t.dims.reduce((a, b) => a * b, 1);
        const buf = Buffer.alloc(n * 4);
        const pos = g.dataStart + t.off;
        fs.readSync(fd, buf, 0, n * 4, pos);
        for (let i = 0; i < n; i++) buf.writeFloatLE(buf.readFloatLE(i * 4) * mult, i * 4);
        fs.writeSync(fd, buf, 0, n * 4, pos);
        bakedSites.push({ tensor: name.slice(0, -'.lora_a'.length), layer, kind, mult });
    }
    fs.closeSync(fd);
    if (g.fd) try { fs.closeSync(g.fd); } catch (_) {}
    return { file: outFile, sha256: sha256File(outFile), sites: bakedSites };
}

// Write matching stats CSV so loadAdapterSites sees effective weight = w_orig * mult (serverScale=1.0).
function writeSynthStats({ baseStatsCsvAbs, outCsv, layerMult = {}, zeroKinds = [] }) {
    const rows = readCsvSimple(baseStatsCsvAbs).map(r => {
        const m = r.tensor.match(/^blk\.(\d+)\.(attn_output|ssm_out|ffn_down)\.weight$/);
        const layer = Number(m[1]), kind = m[2];
        const mult = zeroKinds.includes(kind) ? 0 : (layerMult[layer] !== undefined ? Number(layerMult[layer]) : 1.0);
        return { ...r, weight: (Number(r.weight) * mult).toFixed(6), absA: (Number(r.absA || 0) * Math.abs(mult)).toFixed(4) };
    });
    writeCsv(outCsv, Object.keys(rows[0]), rows);
}

function countPromptLines(f) { return fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(x => x.trim().length > 0).length; }

function makeWatchFile(nPrompts, watchDir) {
    mkdirp(watchDir);
    const margin = JSON.parse(fs.readFileSync(path.join(ROOT, 'results', 'stage3', 'margin_tokens.json'), 'utf8'));
    const watchIds = [margin.T_ref.id, ...margin.T_open.ids];
    const wf = path.join(watchDir, `watch_${nPrompts}.txt`);
    fs.writeFileSync(wf, Array.from({ length: nPrompts }, () => watchIds.join(',')).join('\n') + '\n', 'utf8');
    return wf;
}

function isValidDump(outDir, nPrompts) {
    try {
        const coords = path.join(outDir, 'coords_pos0.bin'), logits = path.join(outDir, 'logits.jsonl');
        if (!fs.existsSync(coords) || !fs.existsSync(logits)) return false;
        const d = R.readMapleDmp(coords), rows = R.loadLogits(logits);
        return d.nPrompts === nPrompts && d.nNames === 65 && rows.length === nPrompts;
    } catch (_) { return false; }
}

function captureDump({ tag, adapter = null, scale = 1, stats = null, promptFile, outRoot, nPrompts }) {
    const outDir = path.join(outRoot, tag);
    const manifestPath = path.join(outRoot, 'capture_manifest.json');
    let manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
    if (isValidDump(outDir, nPrompts)) {
        console.log(`[skip] ${tag} valid dump exists in ${outDir}`);
        manifest[tag] = { tag, adapter, scale, stats, status: 'existing', nPrompts, nNames: 65 };
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
        return outDir;
    }
    mkdirp(outDir);
    const logits = path.join(outDir, 'logits.jsonl');
    const watch = makeWatchFile(nPrompts, path.join(outRoot, '_watch'));
    const args = ['-m', MODEL, '-f', promptFile, '--out-dir', outDir, '--max-gen', '0',
        '--logits-out', logits, '--watch-tokens', watch, '-ngl', '99', '-c', '1024'];
    if (adapter) args.push('--lora-scaled', `${adapter}:${scale}`);
    const t0 = Date.now();
    console.log(`[run ] ${tag} adapter=${adapter || 'base'} scale=${scale} n=${nPrompts}`);
    const res = spawnSync(EXE, args, { cwd: CWD, encoding: 'utf8', windowsHide: true });
    const sec = Number(((Date.now() - t0) / 1000).toFixed(1));
    if (res.status !== 0 || !isValidDump(outDir, nPrompts)) {
        fs.writeFileSync(path.join(outRoot, `FAIL_${tag}.stderr.txt`), String(res.stderr || '') + '\n---\n' + String(res.stdout || ''));
        throw new Error(`capture failed for ${tag}: exit=${res.status} valid=${isValidDump(outDir, nPrompts)} sec=${sec}`);
    }
    manifest[tag] = { tag, adapter, scale, stats, status: 'ok', sec, nPrompts, nNames: 65, promptFile: path.relative(ROOT, promptFile) };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`[ ok ] ${tag} ${sec}s`);
    return outDir;
}

module.exports = {
    ROOT, OUT, EXE, CWD, MODEL, HELDOUT_CHAT, TRAIN40_RAW, EXT40_CHAT, G1_DUMPS,
    sha256File, sha256Buf, mkdirp, readCsvSimple, writeCsv,
    bakeScaledAdapter, writeSynthStats, countPromptLines, captureDump, isValidDump,
};