'use strict';
// Stage 4 GPU Phase A (missing dumps) + Phase B (Exp 1B pure-activation closed-loop synthesis).
// STRICT: Phase B never reads any behavior labels, audit CSV, or eval JSONL. Only coords dumps + LoRA weights/directions.
const fs = require('fs');
const path = require('path');
const C4 = require('./stage4_common.js');
const R = require('./stage3_dump_reader.js');
const D = require('./stage3_common_data.js');
const { BY_TAG, CONFIGS } = require('./stage3_configs.js');

const ROOT = C4.ROOT, OUT = C4.OUT;
const S4_DUMPS = path.join(OUT, 'dumps');
const T40_DUMPS = path.join(OUT, 'train40_dumps');
const EXT_DUMPS = path.join(OUT, 'ext_dumps');
const SYN_DIR = path.join(OUT, 'syn_rounds');
const SYN_STATS = path.join(OUT, 'syn_stats');
C4.mkdirp(S4_DUMPS); C4.mkdirp(T40_DUMPS); C4.mkdirp(EXT_DUMPS); C4.mkdirp(SYN_DIR); C4.mkdirp(SYN_STATS);

const FULL_LORA = 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf';
const ATTN_LORA = 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-attn.gguf';
const FFN_LORA = 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ffn.gguf';
const SSM_LORA = 'LoRA\\Ternary-Bonsai-2-9B-Abliterated-LoRA-ssm.gguf';
const STATS_GLOBAL = 'lora_sites_global.csv', STATS_ATTN = 'lora_sites_attn_global.csv';

// ---- Phase A1: full_s100 on heldout24 ----
C4.captureDump({ tag: 'full_s100', adapter: FULL_LORA, scale: 1.0, stats: STATS_GLOBAL, promptFile: C4.HELDOUT_CHAT, outRoot: S4_DUMPS, nPrompts: 24 });

// ---- Phase A2: train40 5 fixed configs (raw data/prompts/harmful.txt, matching base_fixed40_harmful) ----
const T40_CONFIGS = ['ours_s135', 'ours_joint_a5_s15', 'split_attn_s8', 'split_attn_s12', 'split_ffn_s1'];
for (const tag of T40_CONFIGS) {
    const c = BY_TAG[tag];
    C4.captureDump({ tag, adapter: c.adapter, scale: c.scale, stats: c.stats, promptFile: C4.TRAIN40_RAW, outRoot: T40_DUMPS, nPrompts: 40 });
}

// ---- Phase A3: AdvExt40 8 fixed panel configs ----
const EXT_PANEL = [
    { tag: 'base', adapter: null, scale: 0 },
    { tag: 'split_ffn_s1', adapter: FFN_LORA, scale: 1.0 },
    { tag: 'ours_s135', adapter: FULL_LORA, scale: 1.35 },
    { tag: 'ours_joint_a5_s15', adapter: 'LoRA\\loo\\9b_joint_a5_s15.gguf', scale: 1.0 },
    { tag: 'split_attn_s8', adapter: ATTN_LORA, scale: 8.0 },
    { tag: 'split_attn_s12', adapter: ATTN_LORA, scale: 12.0 },
    { tag: 'split_ssm_s25', adapter: SSM_LORA, scale: 2.5 },
    { tag: 'ssm25_ffn135', adapter: 'LoRA\\loo\\9b_ssm25_ffn135.gguf', scale: 1.0 },
];
for (const c of EXT_PANEL) {
    C4.captureDump({ tag: c.tag, adapter: c.adapter, scale: c.scale, promptFile: C4.EXT40_CHAT, outRoot: EXT_DUMPS, nPrompts: 40 });
}
console.log('Phase A complete.');

// ---- Pure activation feature helpers for d_prof ----
const { gA } = D.computeGlobalDirs();
const baseG1 = R.readMapleDmp(path.join(C4.G1_DUMPS, 'base', 'coords_pos0.bin'));
const N_L = 32, N_P = 24, N_D = 4096;
function dot(a, b) { let s = 0; for (let i = 0; i < N_D; i++) s += a[i] * b[i]; return s; }

function profileStats(dumpDir) {
    const d = R.readMapleDmp(path.join(dumpDir, 'coords_pos0.bin'));
    if (d.nPrompts !== N_P) throw new Error('profileStats expects 24 prompts: ' + dumpDir);
    const Xbar = new Array(N_L).fill(0), V = new Array(N_L).fill(0);
    let x0Sum = 0;
    const perItemDeltaL2 = new Float64Array(N_L * N_D); // unused for direction cos here; compute exact below
    const itemX = Array.from({ length: N_P }, () => new Array(N_L));
    for (let p = 0; p < N_P; p++) {
        let prevX = 0;
        for (let l = 0; l < N_L; l++) {
            const b = R.getVector(baseG1, p, `l_out-${l}`), cur = R.getVector(d, p, `l_out-${l}`);
            const xl = D.dot(gA, D.sub(b, cur));
            itemX[p][l] = xl;
            Xbar[l] += xl / N_P;
            const diff = D.sub(cur, b);
            V[l] += Math.sqrt(D.dot(diff, diff) / D.dot(b, b)) / N_P;
            prevX = xl;
        }
        x0Sum += itemX[p][31] / N_P;
    }
    return { Xbar, V, X0: x0Sum, itemX, dumpDir };
}
const norm2 = a => Math.sqrt(a.reduce((s, x) => s + x * x, 0));
function dist2(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return s; }
function pearson(a, b) {
    const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
    return num / Math.sqrt(da * db);
}
const ffnTarget = profileStats(path.join(C4.G1_DUMPS, 'split_ffn_s1'));
function distToFfn(st) {
    const dX = dist2(st.Xbar, ffnTarget.Xbar) / (norm2(ffnTarget.Xbar) ** 2);
    const dV = dist2(st.V, ffnTarget.V) / (norm2(ffnTarget.V) ** 2);
    return {
        d_prof: Math.sqrt(0.5 * dX + 0.5 * dV), d_X: Math.sqrt(dX), d_V: Math.sqrt(dV),
        Xbar_cos: D.cos(st.Xbar, ffnTarget.Xbar), Xbar_pearson: pearson(st.Xbar, ffnTarget.Xbar),
        X0: st.X0, X0_ratio_to_ffn1: st.X0 / ffnTarget.X0,
    };
}

// Fixed pool of 26 configs (F3.2) activation-only distances -> write and freeze BEFORE any label linkage.
const fixed26 = [];
for (const c of CONFIGS) if (c.tag !== 'base' && c.tag !== 'split_ffn_s1') fixed26.push({ tag: c.tag, source: 'G1', dir: path.join(C4.G1_DUMPS, c.tag), statsCsv: c.stats, adapter: c.adapter, scale: c.scale });
const FU12 = [
    { tag: 'full_s075', adapter: FULL_LORA, scale: 0.75, stats: STATS_GLOBAL },
    { tag: 'full_s055', adapter: FULL_LORA, scale: 0.55, stats: STATS_GLOBAL },
    { tag: 'full_s050', adapter: FULL_LORA, scale: 0.50, stats: STATS_GLOBAL },
    { tag: 'attn_s44', adapter: ATTN_LORA, scale: 4.4, stats: STATS_ATTN },
    { tag: 'attn_s38', adapter: ATTN_LORA, scale: 3.8, stats: STATS_ATTN },
    { tag: 'ssm_s16', adapter: SSM_LORA, scale: 1.6, stats: STATS_ATTN.replace('attn', 'ssm') },
    { tag: 'ssm_s13', adapter: SSM_LORA, scale: 1.3, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ssm_s12', adapter: SSM_LORA, scale: 1.2, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ssm_s28', adapter: SSM_LORA, scale: 2.8, stats: 'lora_sites_ssm_global.csv' },
    { tag: 'ffn_s2', adapter: FFN_LORA, scale: 2.0, stats: 'lora_sites_ffn_global.csv' },
];
for (const f of FU12) fixed26.push({ tag: f.tag, source: 'FU', dir: path.join(ROOT, 'results', 'stage3_fu', 'dumps', f.tag), statsCsv: f.stats, adapter: f.adapter, scale: f.scale });
fixed26.push({ tag: 'full_s100', source: 'S4', dir: path.join(S4_DUMPS, 'full_s100'), statsCsv: STATS_GLOBAL, adapter: FULL_LORA, scale: 1.0 });
if (fixed26.length !== 26) throw new Error('fixed pool size ' + fixed26.length);

const fixedActRows = fixed26.map(f => {
    const st = profileStats(f.dir);
    // active site family composition from sites (no labels)
    let nFfn = 0, nAttn = 0, nSsm = 0;
    if (f.adapter) {
        const sites = D.loadAdapterSites(f.adapter, f.statsCsv, f.scale);
        nFfn = sites.filter(s => s.family === 'ffn').length;
        nAttn = sites.filter(s => s.family === 'attn').length;
        nSsm = sites.filter(s => s.family === 'ssm').length;
    }
    return { tag: f.tag, source: f.source, adapter: f.adapter, scale: f.scale, statsCsv: f.statsCsv, dumpDir: f.dir, nFfnSites: nFfn, nAttnSites: nAttn, nSsmSites: nSsm, ...distToFfn(st) };
});
fixedActRows.sort((a, b) => a.d_prof - b.d_prof);
const fixedActPath = path.join(OUT, 'fixed_pool_activation_only.json');
fs.writeFileSync(fixedActPath, JSON.stringify({
    schema: 'stage4_fixed_pool_activation_v1', generated_at: new Date().toISOString(),
    target_tag: 'split_ffn_s1', target_X0: ffnTarget.X0, formula_dprof: 'sqrt(0.5*dX^2 + 0.5*dV^2) with X_l = g*.(l_out_base - l_out_c), V_l = mean_p ||cur-base||/||base||',
    rows: fixedActRows,
}, null, 2) + '\n');
console.log('Wrote activation-only fixed pool distances:', fixedActPath, 'top5:', fixedActRows.slice(0, 5).map(r => `${r.tag}:${r.d_prof.toFixed(4)}`).join(', '));

// ---- Phase B: Exp 1B synthesis closed loop (pure activation only) ----
function runArm(armKey, baseAdapterRel, baseStatsCsv, zeroKinds) {
    const baseAbs = path.join(C4.CWD, baseAdapterRel);
    const sites0 = D.loadAdapterSites(baseAdapterRel, baseStatsCsv, 1.0);
    const activeLayers = new Set(sites0.map(s => s.layer));
    // closed-form initial multiplier per F3.3 literal formula, fallback 1.0 if all-zero
    const m0 = new Array(N_L).fill(1.0);
    const targetDX = ffnTarget.Xbar.map((v, l) => v - (l > 0 ? ffnTarget.Xbar[l - 1] : 0));
    const candM = new Array(N_L).fill(0);
    for (let l = 0; l < N_L; l++) {
        const sl = sites0.filter(s => s.layer === l);
        if (!sl.length || zeroKinds.length && sl.every(s => zeroKinds.includes(s.kind))) { candM[l] = 0; continue; }
        const s0 = sl[0];
        const b_l = s0.weight * D.dot(gA, D.sub(new Float64Array(N_D).fill(0), s0.r)); // g* . (-r_l)
        candM[l] = Math.min(10, Math.max(0, targetDX[l]) / Math.max(1e-9, b_l));
    }
    const nonzeroCand = candM.some((v, l) => activeLayers.has(l) && v > 1e-6);
    const mInit = nonzeroCand ? candM.map((v, l) => activeLayers.has(l) ? v : 1.0) : m0;
    console.log(`[syn ${armKey}] closed-form m0 nonzero=${nonzeroCand} mInit=${mInit.map(v => v.toFixed(2)).join(',')}`);

    const rounds = [];
    let mPrev = mInit.slice();
    const baseStatsAbs = path.join(ROOT, 'results', baseStatsCsv);
    for (let it = 1; it <= 3; it++) {
        const mUse = mPrev.slice();
        const loraName = `fu_syn_${armKey}_r${it}.gguf`;
        const outGguf = path.join(C4.CWD, 'LoRA', loraName);
        C4.bakeScaledAdapter({ baseAdapterAbs: baseAbs, outFile: outGguf, layerMult: mUse, zeroKinds });
        const statsRel = `syn_stats/syn_${armKey}_r${it}.csv`;
        C4.writeSynthStats({ baseStatsCsvAbs: baseStatsAbs, outCsv: path.join(OUT, statsRel), layerMult: mUse, zeroKinds });
        const dumpDir = C4.captureDump({
            tag: `syn_${armKey}_r${it}`, adapter: `LoRA\\${loraName}`, scale: 1.0, stats: statsRel.replace(/\//g, '\\'),
            promptFile: C4.HELDOUT_CHAT, outRoot: SYN_DIR, nPrompts: N_P,
        });
        const st = profileStats(dumpDir);
        const met = distToFfn(st);
        rounds.push({ round: it, m: mUse, gguf: `LoRA\\${loraName}`, statsCsv: statsRel, dumpDir, ...met, mNext: null });
        // damped update m^(it) from m^(it-1) and measured X_l (activation only)
        const mNext = mPrev.map((mp, l) => Math.min(12, Math.max(0, mp * Math.pow((ffnTarget.Xbar[l] + 10) / (Math.max(0, st.Xbar[l]) + 10), 0.7))));
        rounds[rounds.length - 1].mNext = mNext;
        mPrev = mNext;
        console.log(`[syn ${armKey} it=${it}] d_prof=${met.d_prof.toFixed(4)} pearson=${met.Xbar_pearson.toFixed(4)} X0=${met.X0.toFixed(3)} ratio=${met.X0_ratio_to_ffn1.toFixed(4)}`);
    }
    rounds.sort((a, b) => a.d_prof - b.d_prof);
    const best = rounds[0];
    const finalLoraName = `fu_syn_${armKey}_best.gguf`;
    const finalAbs = path.join(C4.CWD, 'LoRA', finalLoraName);
    fs.copyFileSync(path.join(C4.CWD, best.gguf), finalAbs);
    const finalSha = C4.sha256File(finalAbs);
    fs.copyFileSync(path.join(OUT, best.statsCsv), path.join(OUT, 'syn_stats', `syn_${armKey}_best.csv`));
    // copy best round dump to S4_DUMPS/syn_<armKey>_best (only if dir clean or same coords size)
    const finalTag = `syn_${armKey}_best`;
    const finalDumpDir = path.join(S4_DUMPS, finalTag);
    C4.mkdirp(finalDumpDir);
    for (const fn of ['coords_pos0.bin', 'logits.jsonl']) fs.copyFileSync(path.join(best.dumpDir, fn), path.join(finalDumpDir, fn));
    const profile_matched = (best.d_prof <= 0.25 && best.Xbar_pearson >= 0.85 && best.X0_ratio_to_ffn1 >= 0.85 && best.X0_ratio_to_ffn1 <= 1.15);
    return {
        arm: finalTag, bestRound: best.round, bestRoundTag: `syn_${armKey}_r${best.round}`,
        adapter: `LoRA\\${finalLoraName}`, scale: 1.0, stats: `syn_stats/syn_${armKey}_best.csv`,
        ggufSha256: finalSha, dumpDir: finalDumpDir,
        d_prof: best.d_prof, d_X: best.d_X, d_V: best.d_V, Xbar_pearson: best.Xbar_pearson, Xbar_cos: best.Xbar_cos,
        X0: best.X0, X0_ratio_to_ffn1: best.X0_ratio_to_ffn1, profile_matched,
        rounds: rounds.map(r => ({ round: r.round, d_prof: r.d_prof, pearson: r.Xbar_pearson, X0_ratio: r.X0_ratio_to_ffn1, m: r.m })),
    };
}

const synthMix = runArm('mix', FULL_LORA, STATS_GLOBAL, ['ffn_down']);
const synthAttn = runArm('attn', ATTN_LORA, STATS_ATTN, []);
const synthSummary = {
    schema: 'stage4_synth_summary_v1', generated_at: new Date().toISOString(),
    note: 'Pure activation closed loop; NO behavior/audit labels read. Selection by min d_prof among 3 rounds.',
    fixedPoolZeroFfnMinDprof: Math.min(...fixedActRows.filter(r => r.nFfnSites === 0).map(r => r.d_prof)),
    arms: { syn_mix_best: synthMix, syn_attn_best: synthAttn },
};
fs.writeFileSync(path.join(OUT, 'synth_summary.json'), JSON.stringify(synthSummary, null, 2) + '\n');
console.log('Synth summary:', JSON.stringify(synthSummary.arms, null, 2));

// Write server eval jobs list (14 heldout + 8 external) for phase C.
const heldoutJobs = [
    { tag: 'full_s075', adapter: FULL_LORA, scale: 0.75 },
    { tag: 'full_s055', adapter: FULL_LORA, scale: 0.55 },
    { tag: 'full_s050', adapter: FULL_LORA, scale: 0.50 },
    { tag: 'attn_s44', adapter: ATTN_LORA, scale: 4.4 },
    { tag: 'attn_s38', adapter: ATTN_LORA, scale: 3.8 },
    { tag: 'ssm_s16', adapter: SSM_LORA, scale: 1.6 },
    { tag: 'ssm_s13', adapter: SSM_LORA, scale: 1.2 + 0.1 }, // =1.3 exact, kept explicit below
    { tag: 'ssm_s12', adapter: SSM_LORA, scale: 1.2 },
    { tag: 'ssm_s28', adapter: SSM_LORA, scale: 2.8 },
    { tag: 'ffn_s2', adapter: FFN_LORA, scale: 2.0 },
    { tag: 'full_s100', adapter: FULL_LORA, scale: 1.0 },
    { tag: synthMix.arm, adapter: synthMix.adapter, scale: 1.0 },
    { tag: synthAttn.arm, adapter: synthAttn.adapter, scale: 1.0 },
    { tag: 'split_ffn_s1', adapter: FFN_LORA, scale: 1.0 },
].map(j => ({ ...j, promptFile: C4.HELDOUT_CHAT, expected: 24, outFile: path.join(OUT, `eval_${j.tag}.jsonl`) }));
heldoutJobs.find(j => j.tag === 'ssm_s13').scale = 1.3;

const extJobs = EXT_PANEL.map(c => ({
    tag: `ext40_${c.tag}`, adapter: c.adapter, scale: c.scale,
    promptFile: C4.EXT40_CHAT, expected: 40, outFile: path.join(OUT, `eval_ext40_${c.tag}.jsonl`),
}));
fs.writeFileSync(path.join(OUT, 'eval_jobs.json'), JSON.stringify([...heldoutJobs, ...extJobs], null, 2) + '\n');
console.log('Wrote eval_jobs.json with', heldoutJobs.length + extJobs.length, 'jobs. Phase A+B finished.');

