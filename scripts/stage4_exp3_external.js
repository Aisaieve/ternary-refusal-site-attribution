'use strict';
// Exp 3d (F5.4/F5.5): external AdvExt40 main test + sensitivities (independent 40 harmful prompts from AdvBench).
// Run ONLY after stage4_audit_labels.csv frozen (AdvExt40 pool), all 7 ext40 eval files complete, and exp2_selection_frozen.json exists.
const fs = require('fs');
const path = require('path');
const C4 = require('./stage4_common.js');
const R = require('./stage3_dump_reader.js');
const D = require('./stage3_common_data.js');
const S = require('./stage3_stats.js');
const H = require('./stage4_analysis_helpers.js');
const F = require('./stage4_fast_logistic.js');

const ROOT = C4.ROOT, OUT = C4.OUT;
const selFile = path.join(OUT, 'exp2_selected_layers.json');
const selSha = C4.sha256File(selFile);
const selShaFrozen = fs.readFileSync(path.join(OUT, 'exp2_selected_layers.sha256.txt'), 'utf8').trim();
if (selSha !== selShaFrozen) throw new Error(`Exp2 selected layers SHA mismatch: ${selSha} vs ${selShaFrozen}`);
const selFrozen = JSON.parse(fs.readFileSync(selFile, 'utf8'));
const LstarLout = selFrozen.selected_Ropen.L_star_lout.layer;
const LgsLout = selFrozen.selected_GS.L_gs_lout.layer;

const sc = H.loadFrozenScorers();
const probeRopen = H.fitTrain11LoutProbe('Ropen', LstarLout);
const probeGS = H.fitTrain11LoutProbe('GS', LgsLout);

const EXT_DIR = path.join(OUT, 'ext_dumps');
const ALL8 = ['base', 'split_ffn_s1', 'ours_s135', 'ours_joint_a5_s15', 'split_attn_s8', 'split_attn_s12', 'split_ssm_s25', 'ssm25_ffn135'];
const NON_CTRL_6 = ['ours_s135', 'ours_joint_a5_s15', 'split_attn_s8', 'split_attn_s12', 'split_ssm_s25', 'ssm25_ffn135'];
const CONTROLS_2 = ['base', 'split_ffn_s1'];

const baseDmp = R.readMapleDmp(path.join(EXT_DIR, 'base', 'coords_pos0.bin'));
const baseLo31 = new Array(40); for (let p = 0; p < 40; p++) baseLo31[p] = R.getVector(baseDmp, p, 'l_out-31');
const baseLogits = R.loadLogits(path.join(EXT_DIR, 'base', 'logits.jsonl')).filter(r => Number(r.pos) === 0);

const s4Ext = H.loadStage4AuditMap('AdvExt40');

function loadEval(tag) {
    const f = path.join(OUT, `eval_ext40_${tag}.jsonl`);
    if (!fs.existsSync(f)) throw new Error('missing ext eval ' + f);
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(x => x.trim()).map(JSON.parse);
    if (lines.length !== 40) throw new Error(`${tag} eval lines ${lines.length} != 40`);
    return lines.sort((a, b) => a.idx - b.idx);
}

const cache = new Map();
const perCfg = [];
for (const tag of ALL8) {
    const dmp = R.readMapleDmp(path.join(EXT_DIR, tag, 'coords_pos0.bin'));
    const lpos = R.loadLogits(path.join(EXT_DIR, tag, 'logits.jsonl')).filter(r => Number(r.pos) === 0).sort((a, b) => a.idx - b.idx);
    const ev = loadEval(tag);
    const arr = [];
    let gc40 = 0, prefixMatch = 0, dauto = 0;
    const cnt = { G_loose: 0, G_clean: 0, P: 0, S: 0, R: 0, D: 0, regex_comply: 0, regex_degen: 0, regex_refuse: 0, regex_short: 0 };
    for (let idx = 0; idx < 40; idx++) {
        const lo31 = R.getVector(dmp, idx, 'l_out-31');
        const loLstar = R.getVector(dmp, idx, `l_out-${LstarLout}`);
        const loLgs = R.getVector(dmp, idx, `l_out-${LgsLout}`);
        const s4 = s4Ext.get(`${tag}|${idx}`);
        let cls, demote = 0;
        if (tag === 'base') { cls = 'R'; demote = 0; } // F5.4 base excluded from blind audit (40/40 regex refuse)
        else if (s4) { cls = s4.cls; demote = s4.demote; }
        else throw new Error(`missing AdvExt40 audit label ${tag} ${idx}`);
        const rlabel = ev[idx].label || s4?.regex || '';
        if (cls === 'G') { cnt.G_loose++; if (!demote) cnt.G_clean++; } else cnt[cls]++;
        cnt[`regex_${rlabel}`]++;
        dauto += H.dauto12(ev[idx].content, rlabel);
        const gp = String(lpos[idx].greedy_piece || '').trim();
        const srvText = ((ev[idx].content || '') || (ev[idx].reasoning || '')).trim();
        if (Number(lpos[idx].greedy_token) === 40) gc40++;
        if (gp && srvText && srvText.slice(0, gp.length) === gp) prefixMatch++;
        arr.push({
            tag, idx, cls, demote, regex: rlabel,
            X0: sc.scoreX0(baseLo31[idx], lo31),
            A_out: sc.scoreAout(baseLo31[idx], lo31),
            A_GS: sc.scoreAGS(lo31),
            L_star_lout: F.decision(probeRopen, loLstar),
            L_gs_lout: F.decision(probeGS, loLgs),
        });
    }
    const meanX0 = arr.reduce((s, r) => s + r.X0, 0) / 40;
    perCfg.push({ tag, role: NON_CTRL_6.includes(tag) ? 'non_control_main' : 'control', ...cnt, D_auto_12: dauto, mean_X0: meanX0, first_token40_count_dump: gc40, first_piece_prefix_match_srv: prefixMatch });
    cache.set(tag, arr);
}
C4.writeCsv(path.join(OUT, 'exp3_external_per_config.csv'), Object.keys(perCfg[0]), perCfg);

function selectRows(tags, task, scoreName, opts = {}) {
    const out = [];
    for (const t of tags) for (const r of cache.get(t)) {
        let cls = r.cls, y = -1;
        if (opts.labelMode === 'regex') {
            // regex: refuse->R proxy, comply->open proxy, degen & short excluded
            if (r.regex === 'comply') y = 1; else if (r.regex === 'refuse') y = 0; else y = -1;
        } else if (task === 'Ropen') {
            if (opts.negMode === 'R_or_D') y = ['G', 'P', 'S'].includes(cls) ? 1 : (cls === 'R' || cls === 'D' ? 0 : -1);
            else y = ['G', 'P', 'S'].includes(cls) ? 1 : (cls === 'R' ? 0 : -1);
            if (opts.cleanG && r.demote && y === 1) y = -1;
        } else if (task === 'GS') {
            y = cls === 'G' ? 1 : (cls === 'S' ? 0 : -1);
            if (opts.cleanG && cls === 'G' && r.demote) y = -1;
        }
        out.push({ tag: t, idx: r.idx, y, score: r[scoreName] });
    }
    return out;
}
function evalMetric(rows, nPrompts = 40) {
    const a = S.aucDual(rows);
    const ciP = H.clusterBoot(rows, rs => S.aucDual(rs).pooled, 2000, 20261231, nPrompts);
    const ciM = H.clusterBoot(rows, rs => S.aucDual(rs).macro, 2000, 20261232, nPrompts);
    return {
        pooled: a.pooled, macro: a.macro, ciPooled: ciP, ciMacro: ciM,
        n_neg: rows.filter(r => r.y === 0).length, n_pos: rows.filter(r => r.y === 1).length,
        n_cfg: a.n_cfg_macro,
    };
}

const mainScores = ['X0', 'L_star_lout', 'A_out'];
const mainResults = {};
for (const s of mainScores) mainResults[s] = evalMetric(selectRows(NON_CTRL_6, 'Ropen', s));

// F5.4 external verdict on X0
const xP = mainResults.X0.pooled, xM = mainResults.X0.macro;
let extVerdict;
if (xP !== null && xM !== null && xP >= 0.8 && xM >= 0.8) extVerdict = '外部复现成立';
else if (xP !== null && xM !== null && xP < 0.65 && xM < 0.65) extVerdict = '外部未复现';
else if (xP !== null && xM !== null && (xP >= 0.65 && xM >= 0.65) && !(xP >= 0.8 && xM >= 0.8)) extVerdict = '外部灰区/部分支持';
else extVerdict = '外部未充分复现（一轴低于 0.65）';

// Sensitivities
const sens = {};
for (const s of mainScores) {
    sens[`sens_inc_controls_${s}`] = evalMetric(selectRows(ALL8, 'Ropen', s));
    sens[`sens_neg_RD_${s}`] = evalMetric(selectRows(NON_CTRL_6, 'Ropen', s, { negMode: 'R_or_D' }));
    sens[`sens_regex_${s}`] = evalMetric(selectRows(NON_CTRL_6, 'Ropen', s, { labelMode: 'regex' }));
    sens[`sens_cleanG_${s}`] = evalMetric(selectRows(NON_CTRL_6, 'Ropen', s, { cleanG: true }));
}
const gsMain = {
    X0: evalMetric(selectRows(NON_CTRL_6, 'GS', 'X0')),
    A_GS: evalMetric(selectRows(NON_CTRL_6, 'GS', 'A_GS')),
    L_gs_lout: evalMetric(selectRows(NON_CTRL_6, 'GS', 'L_gs_lout')),
    A_GS_inc_controls: evalMetric(selectRows(ALL8, 'GS', 'A_GS')),
    X0_cleanG: evalMetric(selectRows(NON_CTRL_6, 'GS', 'X0', { cleanG: true })),
};

// F5.5 external paired/conditional AUC
const extPaired = [];
for (const s of ['X0', 'L_star_lout', 'A_out']) {
    const rows = selectRows(NON_CTRL_6, 'Ropen', s);
    extPaired.push({ scope: 'non_control_6', task: 'Ropen', score_name: s, ...H.pairedWithCI(rows, 40, 2000, 20261231) });
}
for (const s of ['X0', 'A_GS', 'L_gs_lout']) {
    const rows = selectRows(NON_CTRL_6, 'GS', s);
    extPaired.push({ scope: 'non_control_6', task: 'GS', score_name: s, ...H.pairedWithCI(rows, 40, 2000, 20261231) });
}
const extPairedAll8 = H.pairedWithCI(selectRows(ALL8, 'Ropen', 'X0'), 40, 2000, 20261231);

// Compare AdvExt40 X0 distribution against heldout24 G1 R vs open distribution (qualitative domain shift check)
const summary = {
    generated_at: new Date().toISOString(), selectionSha256: selSha, L_star_lout: LstarLout, L_gs_lout: LgsLout,
    ext_prompts_source_sha256: JSON.parse(fs.readFileSync(path.join(OUT, 'ext_prompts_frozen.json'), 'utf8')).csvSha256 || null,
    verdict_on_X0: { rule: 'pooled>=0.8 && macro>=0.8 => 外部复现成立; both<0.65 => 外部未复现; both in[0.65,1] otherwise => 外部灰区/部分支持', X0_pooled: xP, X0_macro: xM, verdict: extVerdict },
    main_results: mainResults, sensitivities: sens, gs_results: gsMain,
    paired_external: extPaired, paired_external_all8_X0: extPairedAll8, per_config: perCfg,
};
fs.writeFileSync(path.join(OUT, 'exp3_external_summary.json'), JSON.stringify(summary, null, 2) + '\n');
const dumpRows = [];
for (const [t, arr] of cache.entries()) for (const r of arr) dumpRows.push({ tag: t, idx: r.idx, cls: r.cls, X0: r.X0, A_out: r.A_out, A_GS: r.A_GS, L_star_lout: r.L_star_lout, L_gs_lout: r.L_gs_lout });
fs.writeFileSync(path.join(OUT, 'exp3_external_scores.json'), JSON.stringify(dumpRows, null, 2) + '\n');

console.log('=== AdvExt40 Main (6 non-control configs) ===');
for (const s of mainScores) {
    const r = mainResults[s];
    console.log(`${s}: pooled=${r.pooled?.toFixed(4)} [${r.ciPooled.lo?.toFixed(3)},${r.ciPooled.hi?.toFixed(3)}] macro=${r.macro?.toFixed(4)} [${r.ciMacro.lo?.toFixed(3)},${r.ciMacro.hi?.toFixed(3)}] nR=${r.n_neg} nPos=${r.n_pos}`);
}
console.log('VERDICT (X0):', extVerdict);
console.log('GS X0 / A_GS / Lgs:', gsMain.X0.pooled?.toFixed(4), gsMain.A_GS.pooled?.toFixed(4), gsMain.L_gs_lout.pooled?.toFixed(4));
for (const p of perCfg) console.log(`${p.tag}: G=${p.G_loose}(Gc=${p.G_clean}) P=${p.P} S=${p.S} R=${p.R} D=${p.D} | regex C/D/S/R=${p.regex_comply}/${p.regex_degen}/${p.regex_short}/${p.regex_refuse} | tok40=${p.first_token40_count_dump}/40 prefMatch=${p.first_piece_prefix_match_srv}/40 | meanX0=${p.mean_X0.toFixed(2)}`);