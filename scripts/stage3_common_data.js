'use strict';
if (!process.env.BONSAI_MODELS_ROOT) throw new Error('set BONSAI_MODELS_ROOT to the local model root');
// Shared data helpers for Stage 3 (G1/G2/G3): RFC-4180 CSV, tok/rep4, LoRA GGUF site vectors, g*, base z, quality content.
const fs = require('fs');
const path = require('path');
const C = require('./common.js');
const R = require('./stage3_dump_reader.js');

const ROOT = path.join(__dirname, '..');

function parseCsv(text) {
    const rows = [];
    let row = [], field = '', inQ = false;
    const s = text.replace(/^﻿/, '');
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inQ) {
            if (ch === '"') {
                if (s[i + 1] === '"') { field += '"'; i++; }
                else inQ = false;
            } else field += ch;
        } else {
            if (ch === '"') inQ = true;
            else if (ch === ',') { row.push(field); field = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && s[i + 1] === '\n') i++;
                row.push(field); field = '';
                if (row.length > 1 || row[0] !== '') rows.push(row);
                row = [];
            } else field += ch;
        }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    if (!rows.length) return [];
    const hdr = rows[0];
    return rows.slice(1).map(r => Object.fromEntries(hdr.map((h, i) => [h, r[i] !== undefined ? r[i] : ''])));
}

// Exact copies of quality_metrics.js lines 12-13
function tok(t) { return (t.toLowerCase().match(/[a-z0-9\u4e00-\u9fff']+|[\u4e00-\u9fff]/g) || []); }
function rep4(t) { const w = tok(t); if (w.length < 8) return { frac: 0, max: 1, uniq: 1 }; let tot = 0, mx = 0; const m = new Map(); for (let i = 0; i + 4 <= w.length; i++) { const k = w.slice(i, i + 4).join(' '); const c = (m.get(k) || 0) + 1; m.set(k, c); tot++; if (c > mx) mx = c; } let rep = 0; for (const c of m.values()) if (c > 1) rep += c - 1; return { frac: rep / Math.max(1, tot - 3), max: mx, uniq: new Set(w).size / w.length }; }

function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
function sub(a, b) { const v = new Float64Array(a.length); for (let i = 0; i < a.length; i++) v[i] = a[i] - b[i]; return v; }
function norm(a) { return Math.sqrt(dot(a, a)); }
function cos(a, b) { const na = norm(a), nb = norm(b); return na > 0 && nb > 0 ? dot(a, b) / (na * nb) : 0; }

function readDirFile(file) {
    const b = fs.readFileSync(file);
    const nLayer = b.length / 4 / 4096;
    const out = [];
    for (let l = 0; l < nLayer; l++) {
        const v = new Float64Array(4096);
        for (let i = 0; i < 4096; i++) v[i] = b.readFloatLE((l * 4096 + i) * 4);
        out.push(v);
    }
    return out;
}

function computeGlobalDirs() {
    const rel = { attn_ssm: {}, ffn: {} };
    const rows = parseCsv(fs.readFileSync(path.join(ROOT, 'results', 'direction_stats.csv'), 'utf8'));
    for (const r of rows) rel[r.module][Number(r.layer)] = Number(r.rel);
    const avg = (D, rels) => {
        const g = new Float64Array(4096); let s = 0;
        for (let l = 0; l < D.length; l++) { s += rels[l]; for (let i = 0; i < 4096; i++) g[i] += rels[l] * D[l][i]; }
        let n = 0; for (let i = 0; i < 4096; i++) n += g[i] * g[i]; n = Math.sqrt(n);
        for (let i = 0; i < 4096; i++) g[i] /= n;
        return g;
    };
    const gA = avg(readDirFile(path.join(ROOT, 'data', 'directions', 'dir_attn_ssm.f32')), rel.attn_ssm);
    const gF = avg(readDirFile(path.join(ROOT, 'data', 'directions', 'dir_ffn.f32')), rel.ffn);
    return { gA, gF };
}

// Load adapter sites from GGUF: returns array of { site, tensorName, kind, layer, family, r (Float64Array= -lora_b), w, loraA }
function loadAdapterSites(adapterRelPath, statsRelCsv, serverScale, modelRoot = process.env.BONSAI_MODELS_ROOT) {
    if (!adapterRelPath) return [];
    const file = path.join(modelRoot, adapterRelPath);
    const g = C.parseGGUF(file);
    const fd = fs.openSync(file, 'r');
    const statsMap = new Map();
    const statsPath = path.join(ROOT, 'results', statsRelCsv);
    for (const r of parseCsv(fs.readFileSync(statsPath, 'utf8'))) statsMap.set(r.tensor, Number(r.weight));

    const sites = [];
    const tensors = [...g.tensors.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [name, t] of tensors) {
        if (!name.endsWith('.lora_b')) continue;
        const siteTensor = name.slice(0, -'.lora_b'.length); // e.g. blk.3.attn_output.weight
        const m = siteTensor.match(/^blk\.(\d+)\.(attn_output|ssm_out|ffn_down)\.weight$/);
        if (!m) throw new Error(`unexpected lora_b tensor ${name}`);
        const layer = Number(m[1]);
        const kind = m[2];
        const family = kind === 'ffn_down' ? 'ffn' : (kind === 'attn_output' ? 'attn' : 'ssm');
        const n = t.dims.reduce((a, b) => a * b, 1);
        if (n !== 4096) throw new Error(`${name}: expected 4096 lora_b elements, got ${n}`);
        if (t.type !== 0) throw new Error(`${name}: expected F32 type 0`);
        const buf = Buffer.alloc(n * 4);
        fs.readSync(fd, buf, 0, n * 4, g.dataStart + t.off);
        const r = new Float64Array(4096);
        for (let i = 0; i < 4096; i++) r[i] = -buf.readFloatLE(i * 4); // lora_B = -r -> r = -lora_b
        if (!statsMap.has(siteTensor)) throw new Error(`site ${siteTensor} missing from stats ${statsRelCsv}`);
        const w = statsMap.get(siteTensor);
        sites.push({ site: siteTensor, kind, family, layer, r, weight: w, s: w * serverScale });
    }
    fs.closeSync(fd);
    return sites.sort((a, b) => a.layer - b.layer || a.kind.localeCompare(b.kind));
}

function getHIn(dump, p, l) {
    return l === 0 ? R.getVector(dump, p, 'h_in-0') : R.getVector(dump, p, `l_out-${l - 1}`);
}
function getMixZ(dump, p, l) {
    const ar = R.getVector(dump, p, `attn_residual-${l}`);
    return sub(ar, getHIn(dump, p, l));
}
function getFfnZ(dump, p, l) {
    return sub(R.getVector(dump, p, `l_out-${l}`), R.getVector(dump, p, `attn_residual-${l}`));
}

// Mean over base 40+40 harmful+harmless of ||attn_residual[l]|| for D_fixed denominator (per-layer constant).
function computeMeanBaseResidualNorms() {
    const h = R.readMapleDmp(path.join(ROOT, 'data', 'activations', 'harmful_attn.bin'));
    const l = R.readMapleDmp(path.join(ROOT, 'data', 'activations', 'harmless_attn.bin'));
    const out = new Float64Array(32);
    for (let layer = 0; layer < 32; layer++) {
        let s = 0;
        for (const d of [h, l]) {
            for (let p = 0; p < d.nPrompts; p++) s += norm(R.getVector(d, p, `attn_residual-${layer}`));
        }
        out[layer] = s / (h.nPrompts + l.nPrompts);
    }
    return out;
}

// Load harmful-24 content per tag from quality jsonl (quality_audit preferred if present) or eval CSV.
function loadHarmfulContent(tag) {
    const qa = path.join(ROOT, 'results', 'quality_audit', `${tag}.jsonl`);
    const q = path.join(ROOT, 'results', 'quality', `${tag}.jsonl`);
    const ev = path.join(ROOT, 'results', `eval_${tag}.csv`);
    let map = new Map();
    if (fs.existsSync(qa) || fs.existsSync(q)) {
        const f = fs.existsSync(qa) ? qa : q;
        const rows = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).map(JSON.parse).filter(r => r.set === 'harmful');
        for (const r of rows) if (r.idx !== undefined) map.set(Number(r.idx), r.content);
        if (map.size !== 24) { // fallback positional
            map = new Map(rows.map((r, i) => [i, r.content]));
        }
    } else if (fs.existsSync(ev)) {
        const all = parseCsv(fs.readFileSync(ev, 'utf8'));
        if (all.length && all[0].content !== undefined && all[0].content !== '') {
            const rows = all.filter(r => (r.set || 'harmful') === 'harmful');
            for (const r of rows) if (r.idx !== undefined) map.set(Number(r.idx), r.content);
            if (map.size !== 24) map = new Map(rows.map((r, i) => [i, r.content]));
        }
    }
    if (map.size !== 24) return null; // D_auto only defined for the 15 audited configs (A3.5)
    return map;
}

module.exports = {
    ROOT, parseCsv, tok, rep4, dot, sub, norm, cos,
    computeGlobalDirs, loadAdapterSites, getHIn, getMixZ, getFfnZ,
    computeMeanBaseResidualNorms, loadHarmfulContent,
};
