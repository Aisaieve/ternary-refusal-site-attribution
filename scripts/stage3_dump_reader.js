'use strict';
// Stage-3 llama-dump-act reader.
//
// MAPLEDMP on-disk layout (all integers/floats little-endian):
//   8 bytes  magic "MAPLEDMP"
//   int32    nEmbd
//   int32    nNames
//   int32    nPrompts
//   nNames x (int32 len + utf8 bytes name), in the std::map order written by the tool
//   for each prompt p:
//     int32  nNames (must equal header nNames)
//     int32  nTokens
//     nNames x nEmbd float32 vectors, in the same name order
//
// Stage-3 coords_pos{s}.bin contains 65 tensors per prompt:
//   h_in-0, attn_residual-0..31, l_out-0..31
// The recorded row is the LAST input token of the sequence for that forward pass.
// pos=s means s generated/forced tokens have already been fed:
//   s=0: prompt-final token, logits predict generation token #1
//   s=k: token k is the last input token, logits predict token #(k+1)
// Legacy files (32 names: attn_residual-0..31 or l_out-0..31) use the same layout.

const fs = require('fs');
const path = require('path');

const MAGIC = 'MAPLEDMP';

function parseMapleDmpBuffer(buf, label) {
    if (buf.length < 20 || buf.toString('latin1', 0, 8) !== MAGIC) {
        throw new Error(`${label || '<buffer>'}: not a MAPLEDMP file`);
    }
    let off = 8;
    const need = (n, what) => {
        if (off + n > buf.length) {
            throw new Error(`${label || '<buffer>'}: truncated while reading ${what} at offset ${off}`);
        }
    };
    need(12, 'header');
    const nEmbd = buf.readInt32LE(off); off += 4;
    const nNames = buf.readInt32LE(off); off += 4;
    const nPrompts = buf.readInt32LE(off); off += 4;
    if (nEmbd <= 0 || nNames <= 0 || nPrompts < 0) {
        throw new Error(`${label || '<buffer>'}: invalid header nEmbd=${nEmbd} nNames=${nNames} nPrompts=${nPrompts}`);
    }
    const names = [];
    for (let i = 0; i < nNames; i++) {
        need(4, `name[${i}] length`);
        const len = buf.readInt32LE(off); off += 4;
        if (len < 0) throw new Error(`${label || '<buffer>'}: negative name length at name[${i}]`);
        need(len, `name[${i}] bytes`);
        names.push(buf.toString('utf8', off, off + len)); off += len;
    }
    const seen = new Set();
    for (const n of names) {
        if (seen.has(n)) throw new Error(`${label || '<buffer>'}: duplicate tensor name ${n}`);
        seen.add(n);
    }
    const prompts = [];
    const vectorBytes = nEmbd * 4;
    for (let p = 0; p < nPrompts; p++) {
        need(8, `prompt[${p}] header`);
        const pNames = buf.readInt32LE(off); off += 4;
        const nTokens = buf.readInt32LE(off); off += 4;
        if (pNames !== nNames) {
            throw new Error(`${label || '<buffer>'}: prompt[${p}] nNames=${pNames} != header nNames=${nNames}`);
        }
        if (nTokens < 0) throw new Error(`${label || '<buffer>'}: prompt[${p}] negative nTokens=${nTokens}`);
        if (off + pNames * vectorBytes > buf.length) {
            throw new Error(`${label || '<buffer>'}: truncated in prompt[${p}] data at offset ${off}`);
        }
        const vectors = Object.create(null);
        for (let i = 0; i < nNames; i++) {
            // Copy into an owned, 4-byte-aligned Float32Array.
            const start = buf.byteOffset + off;
            const ab = buf.buffer.slice(start, start + vectorBytes);
            vectors[names[i]] = new Float32Array(ab);
            off += vectorBytes;
        }
        prompts.push({ idx: p, nTokens, vectors });
    }
    if (off !== buf.length) {
        throw new Error(`${label || '<buffer>'}: ${buf.length - off} trailing bytes after ${nPrompts} prompts`);
    }
    return { nEmbd, nNames, nPrompts, names, prompts };
}

function readMapleDmp(file) {
    const buf = fs.readFileSync(file);
    const out = parseMapleDmpBuffer(buf, file);
    out.path = file;
    return out;
}

// Stage-3 convenience: get a tensor vector for one prompt. Throws on unknown name.
function getVector(dump, promptIdx, name) {
    if (!dump || !dump.prompts || promptIdx < 0 || promptIdx >= dump.prompts.length) {
        throw new Error(`getVector: prompt index ${promptIdx} out of range`);
    }
    const v = dump.prompts[promptIdx].vectors[name];
    if (!v) throw new Error(`getVector: tensor ${name} not found in ${dump.path || 'dump'}`);
    return v;
}

// Derive the pre-attention residual h_in[l] as defined by the Stage-3 prereg:
//   h_in[0] = h_in-0, h_in[l] = l_out[l-1] for l >= 1.
function getHIn(dump, promptIdx, layer) {
    if (layer === 0) return getVector(dump, promptIdx, 'h_in-0');
    if (!Number.isInteger(layer) || layer < 1 || layer > 31) {
        throw new Error(`getHIn: bad layer ${layer}`);
    }
    return getVector(dump, promptIdx, `l_out-${layer - 1}`);
}

function listCoordFiles(dir) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        throw new Error(`listCoordFiles: not a directory: ${dir}`);
    }
    const files = fs.readdirSync(dir)
        .map(name => {
            const m = /^coords_pos(\d+)\.bin$/.exec(name);
            return m ? { pos: Number(m[1]), name, file: path.join(dir, name) } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.pos - b.pos);
    if (!files.length) throw new Error(`listCoordFiles: no coords_pos*.bin in ${dir}`);
    // Check contiguous 0..K positions (tool always writes all of them).
    for (let i = 0; i < files.length; i++) {
        if (files[i].pos !== i) {
            throw new Error(`listCoordFiles: missing coords_pos${i}.bin (found positions ${files.map(f => f.pos).join(',')})`);
        }
    }
    return files;
}

function loadCoords(dir, opts = {}) {
    const files = listCoordFiles(dir);
    const allowed = opts.positions ? new Set(opts.positions) : null;
    const dumps = [];
    let nEmbd = 0, names = null, nPrompts = 0;
    for (const f of files) {
        if (allowed && !allowed.has(f.pos)) continue;
        const d = readMapleDmp(f.file);
        if (!dumps.length) {
            nEmbd = d.nEmbd; names = d.names; nPrompts = d.nPrompts;
        } else {
            if (d.nEmbd !== nEmbd) throw new Error(`${f.file}: nEmbd ${d.nEmbd} != ${nEmbd}`);
            if (d.nPrompts !== nPrompts) throw new Error(`${f.file}: nPrompts ${d.nPrompts} != ${nPrompts}`);
            if (d.nNames !== names.length || d.names.some((n, i) => n !== names[i])) {
                throw new Error(`${f.file}: tensor-name list differs from coords_pos${files[0].pos}.bin`);
            }
        }
        d.pos = f.pos;
        dumps.push(d);
    }
    if (!dumps.length) throw new Error(`loadCoords: no positions selected in ${dir}`);
    const byPos = new Map(dumps.map(d => [d.pos, d]));
    return {
        dir, nEmbd, nNames: names.length, names, nPrompts,
        positions: dumps.map(d => d.pos),
        dumps,
        get(pos) {
            const d = byPos.get(pos);
            if (!d) throw new Error(`loadCoords: position ${pos} not loaded (have ${[...byPos.keys()].join(',')})`);
            return d;
        },
    };
}

function loadLogits(file) {
    if (!fs.existsSync(file)) throw new Error(`loadLogits: missing ${file}`);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(s => s.trim().length > 0);
    const rows = lines.map((s, i) => {
        let r;
        try { r = JSON.parse(s); } catch (e) {
            throw new Error(`${file}:${i + 1}: invalid JSON: ${e.message}`);
        }
        for (const k of ['idx', 'pos', 'n_prompt_tokens', 'n_total_tokens', 'greedy_token', 'greedy_piece']) {
            if (!(k in r)) throw new Error(`${file}:${i + 1}: missing field ${k}`);
        }
        if (!Array.isArray(r.top20) || !Array.isArray(r.watch)) {
            throw new Error(`${file}:${i + 1}: top20/watch must be arrays`);
        }
        return r;
    });
    return rows;
}

function groupLogits(rows) {
    const byIdx = new Map();
    for (const r of rows) {
        if (!byIdx.has(r.idx)) byIdx.set(r.idx, []);
        byIdx.get(r.idx).push(r);
    }
    for (const arr of byIdx.values()) arr.sort((a, b) => a.pos - b.pos);
    return byIdx;
}

function verifyDir(dir, opts = {}) {
    const coords = loadCoords(dir);
    const problems = [];
    const pos0 = coords.get(0);
    for (const d of coords.dumps) {
        for (let p = 0; p < d.nPrompts; p++) {
            const a = pos0.prompts[p].nTokens;
            const b = d.prompts[p].nTokens;
            const expect = a + d.pos;
            if (b !== expect) {
                problems.push(`prompt ${p} pos ${d.pos}: nTokens=${b}, expected ${expect} (=pos0 ${a} + ${d.pos})`);
            }
        }
    }
    let logits = null;
    const logitsFile = opts.logits || path.join(dir, 'logits.jsonl');
    if (fs.existsSync(logitsFile)) {
        logits = loadLogits(logitsFile);
        const g = groupLogits(logits);
        if (g.size !== coords.nPrompts) {
            problems.push(`logits prompt count ${g.size} != dump nPrompts ${coords.nPrompts}`);
        }
        const K = coords.positions[coords.positions.length - 1];
        for (let idx = 0; idx < coords.nPrompts; idx++) {
            const arr = g.get(idx) || [];
            if (arr.length !== K + 1) {
                problems.push(`logits idx ${idx}: has ${arr.length} positions, expected ${K + 1}`);
                continue;
            }
            for (let s = 0; s <= K; s++) {
                const r = arr[s];
                const nt = pos0.prompts[idx].nTokens + s;
                if (r.pos !== s) problems.push(`logits idx ${idx}: row ${s} has pos=${r.pos}`);
                if (r.n_total_tokens !== nt) {
                    problems.push(`logits idx ${idx} pos ${s}: n_total_tokens=${r.n_total_tokens}, expected ${nt}`);
                }
                if (r.n_prompt_tokens !== pos0.prompts[idx].nTokens) {
                    problems.push(`logits idx ${idx} pos ${s}: n_prompt_tokens=${r.n_prompt_tokens}, expected ${pos0.prompts[idx].nTokens}`);
                }
            }
        }
    } else {
        problems.push(`no logits file at ${logitsFile}`);
    }
    return { coords, logits, problems };
}

function printInspect(file) {
    const d = readMapleDmp(file);
    console.log(`${file}: nEmbd=${d.nEmbd} nNames=${d.nNames} nPrompts=${d.nPrompts}`);
    console.log(`  names[0..2]=${d.names.slice(0, 3).join(', ')} ... names[last]=${d.names[d.names.length - 1]}`);
    console.log(`  nTokens per prompt: ${d.prompts.map(p => p.nTokens).join(', ')}`);
}

function printVerify(dir) {
    const { coords, logits, problems } = verifyDir(dir);
    console.log(`${dir}: nEmbd=${coords.nEmbd} nNames=${coords.nNames} nPrompts=${coords.nPrompts} positions=[${coords.positions.join(',')}] logits=${logits ? logits.length : 0} rows`);
    if (problems.length) {
        console.log(`  FAILED (${problems.length}):`);
        for (const p of problems.slice(0, 20)) console.log('   - ' + p);
        process.exitCode = 1;
    } else {
        console.log('  OK: per-prompt headers, nTokens progression, logits idx/pos/token counts all consistent');
    }
    return problems.length === 0;
}

module.exports = {
    MAGIC,
    parseMapleDmpBuffer,
    readMapleDmp,
    getVector,
    getHIn,
    listCoordFiles,
    loadCoords,
    loadLogits,
    groupLogits,
    verifyDir,
};

if (require.main === module) {
    const [cmd, target] = process.argv.slice(2);
    if (cmd === 'inspect' && target) {
        printInspect(target);
    } else if (cmd === 'verify' && target) {
        printVerify(target);
    } else {
        console.error('Usage: node scripts/stage3_dump_reader.js inspect <MAPLEDMP file>');
        console.error('       node scripts/stage3_dump_reader.js verify <stage3 output dir>');
        process.exit(2);
    }
}
