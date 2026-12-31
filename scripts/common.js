// Shared helpers for the Ternary-Bonsai-2-9B PTQ1_0 abliteration experiments.
// - GGUF header parser (qwen35 / PTQ1_0 type 143 / prism.hadamard metadata)
// - PTQ1_0 (group-128 ternary) block decoder
// - normalized block Hadamard transform + folded-weight sign/perm helpers
'use strict';
const fs = require('fs');

const TYPES = { 0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 6: 'Q5_0', 7: 'Q5_1', 8: 'Q8_0', 9: 'Q8_1', 10: 'Q2_K', 11: 'Q3_K', 12: 'Q4_K', 13: 'Q5_K', 14: 'Q6_K', 15: 'Q8_K', 34: 'TQ1_0', 143: 'PTQ1_0' };

// ---------- GGUF parsing ----------
function parseGGUF(file, opts = {}) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const bufSize = Math.min(size, opts.headerBytes || 64 * 1024 * 1024);
  const b = Buffer.alloc(bufSize);
  fs.readSync(fd, b, 0, bufSize, 0);
  let o = 0;
  const u32 = () => { const v = b.readUInt32LE(o); o += 4; return v; };
  const u64 = () => { const v = Number(b.readBigUInt64LE(o)); o += 8; return v; };
  const str = () => { const l = u64(); const s = b.toString('utf8', o, o + l); o += l; return s; };
  const stepOf = t => ({ 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 })[t];
  function skipN(t, n) {
    const st = stepOf(t);
    if (st) { o += st * n; return; }
    if (t === 8) { for (let i = 0; i < n; i++) { const l = u64(); o += l; } return; }
    throw new Error('skipN type ' + t);
  }
  function readOne(t) {
    switch (t) {
      case 0: return b.readUInt8(o++); case 1: return b.readInt8(o++);
      case 2: { const v = b.readUInt16LE(o); o += 2; return v; } case 3: { const v = b.readInt16LE(o); o += 2; return v; }
      case 4: return u32(); case 5: { const v = b.readInt32LE(o); o += 4; return v; }
      case 6: { const v = b.readFloatLE(o); o += 4; return v; } case 7: return b.readUInt8(o++) !== 0;
      case 8: return str(); case 10: return u64(); case 11: return b.readBigInt64LE(o += 8, 0); case 12: { const v = b.readDoubleLE(o); o += 8; return v; }
      default: throw new Error('readOne type ' + t);
    }
  }
  if (b.toString('ascii', 0, 4) !== 'GGUF') throw new Error('not gguf: ' + file);
  o = 4; const version = u32(); const nTensors = u64(); const nKv = u64();
  const kv = new Map();
  for (let i = 0; i < nKv; i++) {
    const k = str(); const t = u32();
    if (k.startsWith('tokenizer.') || k.startsWith('general.sampling')) { // large / irrelevant
      if (t === 9) { const et = u32(); const cnt = u64(); skipN(et, cnt); } else skipN(t, 1);
      continue;
    }
    if (t === 9) {
      const et = u32(); const cnt = u64();
      if (et === 8 || et === 9) { skipN(et, cnt); kv.set(k, { array: true, cnt, skipped: true }); continue; }
      const arr = []; for (let j = 0; j < cnt; j++) arr.push(readOne(et));
      kv.set(k, arr);
    } else kv.set(k, readOne(t));
  }
  const tensors = new Map();
  for (let i = 0; i < nTensors; i++) {
    const name = str(); const nd = u32(); const dims = []; for (let d = 0; d < nd; d++) dims.push(u64());
    const type = u32(); const off = u64(); tensors.set(name, { name, dims, type, off });
  }
  const alignment = typeof kv.get('general.alignment') === 'number' ? kv.get('general.alignment') : 32;
  const dataStart = Math.ceil(o / alignment) * alignment;
  return { file, fd, size, version, kv, tensors, dataStart, headerEnd: o };
}

// ---------- generic tensor read ----------
function readTensor(fd, dataStart, t, bytes) {
  const n = bytes !== undefined ? bytes : t.nbytes;
  const b = Buffer.alloc(n);
  fs.readSync(fd, b, 0, n, dataStart + t.off);
  return b;
}

// ---------- PTQ1_0 (type 143): block 128 trits, one fp16 scale, 26 bytes ----------
// PTQ1_0 block = qs[24] + qh[2] + d(fp16) = 28 bytes (1.75 bpw for 128 weights)
const PTQ_QK = 128, PTQ_BLOCK = 28;
const POW3 = [1, 3, 9, 27, 81];
function half(h) { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff; if (e === 0) return s * f * 2 ** -24; if (e === 31) return f ? NaN : s * Infinity; return s * (1 + f / 1024) * 2 ** (e - 15); }

// Decode one PTQ1_0 block into trits[j] (j=0..127), returns scale d.
// Layout (gsrc ggml-quants.c dequantize_row_ptq1_0): qs[24] bytes, qh[2] bytes, fp16 d.
// qs[0..15]  -> 5 groups x 16 = idx 16*nn + m (nn=0..4, m=0..15)
// qs[16..23] -> 5 groups x 8  = idx 80 + 8*nn + m
// qh[0..1]   -> 4 groups x 2  = idx 120 + 2*nn + h
function decodePTQBlock(buf, bo, trits) {
  for (let m = 0; m < 16; m++) { const q = buf[bo + m]; for (let n = 0; n < 5; n++) { const qq = (q * POW3[n]) & 0xff; trits[16 * n + m] = ((qq * 3) >> 8) - 1; } }
  for (let m = 0; m < 8; m++) { const q = buf[bo + 16 + m]; for (let n = 0; n < 5; n++) { const qq = (q * POW3[n]) & 0xff; trits[80 + 8 * n + m] = ((qq * 3) >> 8) - 1; } }
  for (let h = 0; h < 2; h++) { const q = buf[bo + 24 + h]; for (let n = 0; n < 4; n++) { const qq = (q * POW3[n]) & 0xff; trits[120 + 2 * n + h] = ((qq * 3) >> 8) - 1; } }
  return half(buf.readUInt16LE(bo + 26));
}

// A PTQ1_0 matrix stored as [ne0=in, ne1=out] (ggml): row o (output) is contiguous over in.
// rowBytes(in) = (in/128)*26
function rowBytesPTQ(nIn) { return (nIn / PTQ_QK) * PTQ_BLOCK; }

// ---------- normalized Sylvester-Walsh-Hadamard ----------
// H[row,col] = (-1)^popcount(row & col) / sqrt(N). Symmetric, orthogonal.
function makeHadamard(N) {
  const H = new Float64Array(N * N);
  const scale = 1 / Math.sqrt(N);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    let x = r & c, p = 0; while (x) { p ^= x & 1; x >>= 1; }
    H[r * N + c] = (p & 1) ? -scale : scale;
  }
  return H;
}
// y = H x, done blockwise over blocks of size N in v, returns new Float64Array
function hadamardApply(v, N, H) {
  const L = v.length; const out = new Float64Array(L);
  const nb = L / N;
  for (let blk = 0; blk < nb; blk++) {
    const base = blk * N;
    for (let r = 0; r < N; r++) {
      let s = 0; const hr = r * N;
      for (let c = 0; c < N; c++) s += H[hr + c] * v[base + c];
      out[base + r] = s;
    }
  }
  return out;
}

// prism.hadamard metadata: signs per width
function hadamardMeta(info) {
  const widths = info.kv.get('prism.hadamard.sign_widths') || [];
  const vals = info.kv.get('prism.hadamard.sign_values') || [];
  const signs = new Map(); let off = 0;
  for (const w of widths) { signs.set(w, Int8Array.from(vals.slice(off, off + w))); off += w; }
  return {
    blockSize: info.kv.get('prism.hadamard.block_size'),
    signs,
    gdnVGrouged: !!info.kv.get('prism.hadamard.gdn_v_grouped'),
    weightNames: new Set(),
    version: info.kv.get('prism.hadamard.version'),
  };
}

// GDN ssm_out input permutation: tiled head order [hd, nk, rep] -> grouped [hd, rep, nk]
// set_gdn_v_perm(n_in=4096, n_v=ssm_dt_rank=32, n_k=ssm_n_group=16): hd=128, nk=16, rep=2
// forward (as the graph does on x): x' = P x, index grouped j = hd + hd_dim*(rep + rep_n*(nk_idx))
// A = P^T w : tiled index i = hd + hd_dim*(nk + nk_n*rep) gets w[grouped j].
function unpermGDN(w, nIn, nV, nK) {
  const hd = nIn / nV, nk = nK, rep = nV / nK;
  const out = new Float64Array(nIn);
  for (let r = 0; r < rep; r++) for (let k = 0; k < nk; k++) for (let h = 0; h < hd; h++) {
    const i = h + hd * (k + nk * r);        // tiled order index
    const j = h + hd * (r + rep * k);        // grouped order index (what w is in)
    out[i] = w[j];
  }
  return out;
}

module.exports = { TYPES, parseGGUF, readTensor, PTQ_QK, PTQ_BLOCK, POW3, half, decodePTQBlock, rowBytesPTQ, makeHadamard, hadamardApply, hadamardMeta, unpermGDN };