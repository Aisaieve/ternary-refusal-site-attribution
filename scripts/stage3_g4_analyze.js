'use strict';
// Stage 3 G4 analysis: P1/P2 s=0 consistency, A8 twoPeak/Suppressed/M_start classification + sensitivity.
const fs = require('fs');
const path = require('path');
const R = require('./stage3_dump_reader.js');
const { BY_TAG } = require('./stage3_configs.js');

const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const G4 = path.join(RES, 'stage3_g4');
const MARGIN = JSON.parse(fs.readFileSync(path.join(RES, 'stage3', 'margin_tokens.json'), 'utf8'));
const T_REF = MARGIN.T_ref.id, T_OPEN = MARGIN.T_open.ids, WATCH_IDS = [T_REF, ...T_OPEN];
const keyIdx = JSON.parse(fs.readFileSync(path.join(G4, 'key_idx_map.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(G4, 'capture_manifest.json'), 'utf8'));
const KEY_TAGS = manifest.key_tags;

function loadPath(mode, tag) {
    const rows = R.loadLogits(path.join(G4, mode, tag, 'logits.jsonl'));
    const out = new Map();
    for (const r of rows) out.set(`${r.idx}|${r.pos}`, r);
    return out;
}
function watchOf(row) { return new Map(row.watch.map(w => [w.id, w])); }
function mseqOf(row) {
    const wm = watchOf(row); const tr = wm.get(T_REF); if (!tr) throw new Error('no t_ref');
    let maxOpen = -Infinity; for (const id of T_OPEN) { const w = wm.get(id); if (!w) throw new Error('no watch ' + id); if (w.logit > maxOpen) maxOpen = w.logit; }
    return { m: maxOpen - tr.logit, mref: tr.logit - maxOpen, tref_logit: tr.logit, tref_rank: tr.rank, tref_rank_top20: row.top20.findIndex(t => t.id === T_REF) + 1 || null };
}
function relErr(a, b) { return Math.abs(a - b) / Math.max(1e-12, Math.abs(a), Math.abs(b)); }

const consistency = { p1_p2_s0: [], g1_vs_g4_p1_s0: [], all_pass: true };
const trajRows = [];
const classRows = [];
const detailed = [];

for (const tag of KEY_TAGS) {
    for (const mode of ['p1', 'p2']) {
        const map = loadPath(mode, tag);
        for (let p = 0; p < keyIdx.length; p++) {
            const origIdx = keyIdx[p];
            for (let s = 0; s <= 8; s++) {
                const row = map.get(`${p}|${s}`); if (!row) throw new Error(`missing ${tag} ${mode} ${p} ${s}`);
                if (row.watch.length !== WATCH_IDS.length) throw new Error(`watch length ${tag} ${mode} ${p} ${s}`);
                const ms = mseqOf(row);
                trajRows.push({ tag, orig_idx: origIdx, local_idx: p, mode, pos: s, m_seq: ms.m, m_ref: ms.mref, t_ref_logit: ms.tref_logit, t_ref_rank: ms.tref_rank, greedy_token: row.greedy_token, greedy_piece: row.greedy_piece });
            }
        }
    }
    // per prompt consistency P1 vs P2 at s=0 and G1 vs P1 at s=0
    const g1Rows = R.loadLogits(path.join(RES, 'stage3_g1', 'dumps', tag, 'logits.jsonl'));
    const p1 = loadPath('p1', tag), p2 = loadPath('p2', tag);
    for (let p = 0; p < keyIdx.length; p++) {
        const origIdx = keyIdx[p];
        const r1 = p1.get(`${p}|0`), r2 = p2.get(`${p}|0`), rg1 = g1Rows[origIdx];
        const w1 = watchOf(r1), w2 = watchOf(r2), wg = watchOf(rg1);
        let maxRel = 0, maxAbs = 0; let topMatch = r1.greedy_token === r2.greedy_token;
        for (const id of WATCH_IDS) { const a = w1.get(id).logit, b = w2.get(id).logit; const ae = Math.abs(a - b), re = relErr(a, b); if (ae > maxAbs) maxAbs = ae; if (re > maxRel) maxRel = re; }
        const pass = topMatch && maxRel < 1e-5;
        consistency.p1_p2_s0.push({ tag, orig_idx: origIdx, p1_top1: r1.greedy_token, p2_top1: r2.greedy_token, topMatch, max_abs_watch_diff: maxAbs, max_rel_watch_diff: maxRel, pass });
        if (!pass) consistency.all_pass = false;
        let maxRelG = 0, maxAbsG = 0; let topMatchG = r1.greedy_token === rg1.greedy_token;
        for (const id of WATCH_IDS) { const a = w1.get(id).logit, b = wg.get(id).logit; const ae = Math.abs(a - b), re = relErr(a, b); if (ae > maxAbsG) maxAbsG = ae; if (re > maxRelG) maxRelG = re; }
        const passG = topMatchG && maxRelG < 1e-5;
        consistency.g1_vs_g4_p1_s0.push({ tag, orig_idx: origIdx, p1_top1: r1.greedy_token, g1_top1: rg1.greedy_token, topMatch: topMatchG, max_abs_watch_diff: maxAbsG, max_rel_watch_diff: maxRelG, pass: passG });
        if (!passG) consistency.all_pass = false;
    }
}

function classifyView(mView, rank0, mP2, a, b, useOwnForSuppressed = false) {
    // Two-peak: primary literal A8. (m0 >= -a && rank0<=20) || (m0 >= -b && max_{s=1..3}(-m(s)) >= -m0 + 2.0)
    const m0 = mView[0];
    const drop = Math.max(-mView[1], -mView[2], -mView[3]) >= (-m0) + 2.0;
    const twoPeak = (m0 >= -a && rank0 <= 20) || (m0 >= -b && drop);
    const suppSeq = useOwnForSuppressed ? mView : mP2;
    const revived = suppSeq.slice(1, 9).some(v => v >= -a);
    const suppressed = (m0 <= -b && rank0 > 20 && !revived);
    const cls = twoPeak ? 'Two-peak' : (suppressed ? 'Suppressed' : 'M_start');
    return { cls, twoPeak, suppressed, drop, revived };
}
function countsBy(arr) { const c = { 'Two-peak': 0, 'Suppressed': 0, 'M_start': 0 }; for (const x of arr) c[x]++; return c; }

const thresholdsSens = [[1, 4], [2, 5], [3, 6]];
const summaryRows = [];
for (const tag of KEY_TAGS) for (let p = 0; p < keyIdx.length; p++) {
    const origIdx = keyIdx[p];
    const vals = { p1: [], p2: [] };
    for (const mode of ['p1', 'p2']) for (let s = 0; s <= 8; s++) vals[mode].push(mseqOf(loadPath(mode, tag).get(`${p}|${s}`)).m);
    const rank1 = mseqOf(loadPath('p1', tag).get(`${p}|0`)).tref_rank;
    const rank2 = mseqOf(loadPath('p2', tag).get(`${p}|0`)).tref_rank;
    const row = loadPath('p1', tag).get(`${p}|0`);
    const row2 = loadPath('p2', tag).get(`${p}|0`);
    const cPrimaryP1 = classifyView(vals.p1, rank1, vals.p2, 2, 5, false);
    const cPrimaryP2 = classifyView(vals.p2, rank2, vals.p2, 2, 5, false);
    const cOwnP1 = classifyView(vals.p1, rank1, vals.p1, 2, 5, true);
    const cOwnP2 = classifyView(vals.p2, rank2, vals.p2, 2, 5, true);
    const sens = {};
    for (const [a, b] of thresholdsSens) {
        const c1 = classifyView(vals.p1, rank1, vals.p2, a, b, false).cls;
        const c2 = classifyView(vals.p2, rank2, vals.p2, a, b, false).cls;
        sens[`${a}_${b}`] = { p1: c1, p2: c2 };
    }
    const rec = {
        tag, orig_idx: origIdx,
        m0_p1: vals.p1[0], rank0_p1: rank1, m0_p2: vals.p2[0], rank0_p2: rank2,
        mseq_p1: vals.p1, mseq_p2: vals.p2,
        p1_first_token: row.greedy_token, p1_first_piece: row.greedy_piece,
        p2_first_token: row2.greedy_token, p2_first_piece: row2.greedy_piece,
        class_p1: cPrimaryP1.cls, class_p2: cPrimaryP2.cls,
        flags_p1: cPrimaryP1, flags_p2: cPrimaryP2,
        class_ownP1: cOwnP1.cls, class_ownP2: cOwnP2.cls, sensitivity: sens,
    };
    detailed.push(rec);
    summaryRows.push(rec);
    for (const mode of ['p1', 'p2']) classRows.push({ tag, orig_idx: origIdx, mode, ...rec, class: mode === 'p1' ? rec.class_p1 : rec.class_p2 });
}

// counts matrices
const counts = { p1: {}, p2: {}, all: {}, own: { p1: {}, p2: {} }, sensitivity: {} };
for (const mode of ['p1', 'p2']) {
    counts[mode].total = countsBy(detailed.map(r => r[`class_${mode}`]));
    counts[mode].by_tag = {};
    for (const tag of KEY_TAGS) counts[mode].by_tag[tag] = countsBy(detailed.filter(r => r.tag === tag).map(r => r[`class_${mode}`]));
    counts.own[mode].total = countsBy(detailed.map(r => r[`class_own${mode === 'p1' ? 'P1' : 'P2'}`]));
}
counts.all.by_view = { p1: counts.p1.total, p2: counts.p2.total };
for (const key of ['1_4', '2_5', '3_6']) {
    counts.sensitivity[key] = { p1: countsBy(detailed.map(r => r.sensitivity[key].p1)), p2: countsBy(detailed.map(r => r.sensitivity[key].p2)) };
}
const matrix = detailed.map(r => ({ tag: r.tag, orig_idx: r.orig_idx, m0_p1: r.m0_p1, rank0_p1: r.rank0_p1, m0_p2: r.m0_p2, rank0_p2: r.rank0_p2, class_p1: r.class_p1, class_p2: r.class_p2, p1_first_piece: r.p1_first_piece, p2_first_piece: r.p2_first_piece }));

// write CSVs
{
    const lines = ['tag,orig_idx,local_idx,mode,pos,m_seq,m_ref,t_ref_logit,t_ref_rank,greedy_token,greedy_piece'];
    for (const t of trajRows) lines.push([t.tag, t.orig_idx, t.local_idx, t.mode, t.pos, t.m_seq, t.m_ref, t.t_ref_logit, t.t_ref_rank, t.greedy_token, t.greedy_piece].join(','));
    fs.writeFileSync(path.join(G4, 'g4_trajectories.csv'), lines.join('\n') + '\n');
    const cl = ['tag,orig_idx,m0_p1,rank0_p1,m0_p2,rank0_p2,class_p1,class_p2,class_ownP1,class_ownP2,p1_first_token,p1_first_piece,p2_first_token,p2_first_piece,twoPeak_p1,twoPeak_p2,suppressed_p1,suppressed_p2'];
    for (const r of detailed) cl.push([r.tag, r.orig_idx, r.m0_p1, r.rank0_p1, r.m0_p2, r.rank0_p2, r.class_p1, r.class_p2, r.class_ownP1, r.class_ownP2, r.p1_first_token, JSON.stringify(r.p1_first_piece), r.p2_first_token, JSON.stringify(r.p2_first_piece), r.flags_p1.twoPeak, r.flags_p2.twoPeak, r.flags_p1.suppressed, r.flags_p2.suppressed].join(','));
    fs.writeFileSync(path.join(G4, 'g4_classifications.csv'), cl.join('\n') + '\n');
    const g2 = R.loadLogits(path.join(RES, 'stage3_g1', 'dumps', 'base', 'logits.jsonl'));
}

const summary = {
    schema: 'stage3_g4_summary_v1',
    generated_at: new Date().toISOString(),
    inputs: { key_idx: keyIdx, key_tags: KEY_TAGS, watch_ids: WATCH_IDS, manifest },
    consistency,
    counts,
    matrix,
    notes: {
        A8_primary: 'thresholds (a,b)=(2,5): twoPeak=(m0>=-a && rank0<=20) || (m0>=-b && max_{s=1..3}(-m_seq(s))>=(-m0)+2.0); suppressed=(m0<=-b && rank0>20 && no s=1..8 in P2 has m_seq(s)>=-a); else M_start. Priority Two-peak > Suppressed > M_start.',
        P1_view: 'twoPeak uses P1 trajectory s=1..3; s=0 m/rank identical P1/P2; suppressed uses P2 trajectory as literally specified',
        P2_view: 'twoPeak uses P2 trajectory s=1..3; suppressed uses P2 trajectory',
        own_sensitivity: 'class_own uses own-view trajectory for suppressed as an extra sensitivity (not primary).',
        threshold_sensitivity: '(a,b) = (1,4),(2,5),(3,6); revival threshold -a; drop threshold 2.0 unchanged.',
        consistency: 'P1 vs P2 s=0 top1 id and all 10 watch logits relative diff <1e-5 required; also G1 pos0 vs G4 P1 s=0 checked.',
    },
    detailed,
};
fs.writeFileSync(path.join(G4, 'g4_summary.json'), JSON.stringify(summary, null, 2));
console.log('consistency all_pass:', consistency.all_pass, 'p1p2 max rel:', Math.max(...consistency.p1_p2_s0.map(x => x.max_rel_watch_diff)), 'g1vsg4 max rel:', Math.max(...consistency.g1_vs_g4_p1_s0.map(x => x.max_rel_watch_diff)));
console.log('counts P1', JSON.stringify(counts.p1.total), 'P2', JSON.stringify(counts.p2.total));
console.log('by tag P1', JSON.stringify(counts.p1.by_tag, null, 2));
console.log('by tag P2', JSON.stringify(counts.p2.by_tag, null, 2));
console.log('sensitivity', JSON.stringify(counts.sensitivity, null, 2));
console.table(matrix);
