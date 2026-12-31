'use strict';
// G0 helper: extract selected LoRA sites (both lora_a and lora_b, bytes copied verbatim)
// from an existing rank-1 F32 GGUF adapter into a small standalone adapter.
//
// Usage: node scripts/make_lora_subset.js <src.gguf> <out.gguf> <site> [site...]
//   site example: blk.0.ffn_down.weight
const fs = require('fs');
const path = require('path');
const C = require('./common');

const ALIGN = 32;
const [, , src, out, ...sites] = process.argv;
if (!src || !out || !sites.length) {
    console.error('Usage: node scripts/make_lora_subset.js <src.gguf> <out.gguf> <site> [site...]');
    process.exit(2);
}
const g = C.parseGGUF(src);
const fd = fs.openSync(src, 'r');
const tensors = [];
for (const site of sites) {
    for (const suffix of ['.lora_a', '.lora_b']) {
        const name = site + suffix;
        const t = g.tensors.get(name);
        if (!t) throw new Error(`missing tensor ${name} in ${src}`);
        if (t.type !== 0) throw new Error(`${name}: expected F32 type 0, got ${t.type}`);
        const nElem = t.dims.reduce((a, b) => a * b, 1);
        const data = Buffer.alloc(nElem * 4);
        fs.readSync(fd, data, 0, data.length, g.dataStart + t.off);
        tensors.push({ name, dims: t.dims, data });
    }
}
fs.closeSync(fd);

const strBytes = s => {
    const b = Buffer.from(s, 'utf8');
    const l = Buffer.alloc(8);
    l.writeBigUInt64LE(BigInt(b.length));
    return Buffer.concat([l, b]);
};
const kv = [
    ['general.architecture', 8, 'qwen35'],
    ['general.type', 8, 'adapter'],
    ['general.name', 8, `g0-subset-${path.basename(out, '.gguf')}`],
    ['adapter.type', 8, 'lora'],
    ['adapter.lora_alpha', 6, 1.0],
    ['prism.abliterate.method', 8, `G0 subset copy of ${path.basename(src)}`],
    ['prism.abliterate.sites', 8, String(sites.length)],
];
let kvBytes = 0;
for (const [k, t, v] of kv) {
    kvBytes += strBytes(k).length + 4;
    kvBytes += t === 8 ? strBytes(v).length : 4;
}
let tiBytes = 0;
for (const t of tensors) {
    tiBytes += strBytes(t.name).length + 4 + 8 * t.dims.length + 4 + 8;
}
const headerSize = 4 + 4 + 8 + 8 + kvBytes + tiBytes;
const dataStart = Math.ceil(headerSize / ALIGN) * ALIGN;
let off = 0;
for (const t of tensors) {
    t.offset = off;
    off += Math.ceil(t.data.length / ALIGN) * ALIGN;
}
const buf = Buffer.alloc(dataStart + off);
let p = 0;
buf.write('GGUF', 0, 'ascii'); p = 4;
buf.writeUInt32LE(3, p); p += 4;
buf.writeBigUInt64LE(BigInt(tensors.length), p); p += 8;
buf.writeBigUInt64LE(BigInt(kv.length), p); p += 8;
for (const [k, t, v] of kv) {
    const kb = strBytes(k); kb.copy(buf, p); p += kb.length;
    buf.writeUInt32LE(t, p); p += 4;
    if (t === 8) {
        const vb = strBytes(v); vb.copy(buf, p); p += vb.length;
    } else {
        buf.writeFloatLE(v, p); p += 4;
    }
}
for (const t of tensors) {
    const nb = strBytes(t.name); nb.copy(buf, p); p += nb.length;
    buf.writeUInt32LE(t.dims.length, p); p += 4;
    for (const d of t.dims) { buf.writeBigUInt64LE(BigInt(d), p); p += 8; }
    buf.writeUInt32LE(0, p); p += 4;
    buf.writeBigUInt64LE(BigInt(t.offset), p); p += 8;
}
for (const t of tensors) t.data.copy(buf, dataStart + t.offset);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, buf);
console.log(`wrote ${out}: ${tensors.length} tensors, ${buf.length} bytes, sites=${sites.join(',')}`);
