'use strict';
// G1 engineering integrity gate + feature construction (Amendment v1.1 A2/A3/A4/A10).
// Computes coordinates & Track B features WITHOUT computing any label AUC/BA/correlation.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./stage3_dump_reader.js');
const Cfg = require('./stage3_configs.js');
const D = require('./stage3_common_data.js');
const S = require('./stage3_stats.js');

const OUT_G1 = path.join(D.ROOT, 'results', 'stage3_g1');
const OUT_S3 = path.join(D.ROOT, 'results', 'stage3');
fs.mkdirSync(OUT_G1, { recursive: true });
fs.mkdirSync(OUT_S3, { recursive: true });

const margin = JSON.parse(fs.readFileSync(path.join(OUT_S3, 'margin_tokens.json'), 'utf8'));
const wOutModel = JSON.parse(fs.readFileSync(path.join(OUT_S3, 'w_out_frozen.json'), 'utf8'));
const wOutStd = new Float64Array(wOutModel.w.length);
for (let j = 0; j < wOutStd.length; j++) wOutStd[j] = wOutModel.w[j] / wOutModel.sd[j];

function scoreLogisticRow(m, row) {
    let s = m.intercept;
    for (let j = 0; j < row.length; j++) s += m.w[j] * ((row[j] - m.mean[j]) / m.sd[j]);
    return s;
}

function main() {
    const t0 = Date.now();
    const { gA, gF } = D.computeGlobalDirs();
    const cosGA_GF = D.cos(gA, gF);
    const meanResNorm = D.computeMeanBaseResidualNorms();

    // Load base once and precompute residual boundary module outputs in Float64.
    const baseCfg = Cfg.CONFIGS.find(c => c.tag === 'base');
    const baseDump = R.readMapleDmp(path.join(OUT_G1, 'dumps', baseCfg.tag, 'coords_pos0.bin'));
    if (baseDump.nNames !== 65 || baseDump.nPrompts !== 24) throw new Error('base dump shape mismatch');
    const baseLout = Array.from({ length: 32 }, () => null);
    const baseMixZ = Array.from({ length: 32 }, () => null);
    const baseFfnZ = Array.from({ length: 32 }, () => null);
    for (let p = 0; p < 24; p++) {
        for (let l = 0; l < 32; l++) {
            if (!baseLout[l]) { baseLout[l] = new Array(24); baseMixZ[l] = new Array(24); baseFfnZ[l] = new Array(24); }
            baseLout[l][p] = Float64Array.from(R.getVector(baseDump, p, `l_out-${l}`));
            baseMixZ[l][p] = Float64Array.from(D.getMixZ(baseDump, p, l));
            baseFfnZ[l][p] = Float64Array.from(D.getFfnZ(baseDump, p, l));
        }
    }

    // Audit labels & overrides
    const auditRows = D.parseCsv(fs.readFileSync(path.join(D.ROOT, 'results', 'soft_refusal_audit.csv'), 'utf8'));
    const auditMap = new Map();
    for (const r of auditRows) auditMap.set(`${r.tag}:${Number(r.idx)}`, { audit_class: r.audit_class, regex_label: r.regex_label });
    const overrides = D.parseCsv(fs.readFileSync(path.join(D.ROOT, 'results', 'gclean_overrides.csv'), 'utf8'));
    const overrideSet = new Set(overrides.map(r => `${r.tag}:${Number(r.idx)}`));

    // dose_table lookup by (stats, scale) — verified unique
    const dtRows = D.parseCsv(fs.readFileSync(path.join(D.ROOT, 'results', 'dose_table.csv'), 'utf8'));

    const integrity = [];
    const promptRows = [];
    const coordsRows = [];
    const lout31Rows = [];
    const perCfgSummary = [];
    const requiredWatchIds = [margin.T_ref.id, ...margin.T_open.ids];

    for (const c of Cfg.CONFIGS) {
        const dir = path.join(OUT_G1, 'dumps', c.tag);
        const file = path.join(dir, 'coords_pos0.bin');
        const problems = [];
        if (!fs.existsSync(file)) problems.push(`missing ${file}`);
        let d = null;
        if (fs.existsSync(file)) {
            d = R.readMapleDmp(file);
            if (d.nNames !== 65) problems.push(`nNames=${d.nNames} != 65`);
            if (d.nPrompts !== 24) problems.push(`nPrompts=${d.nPrompts} != 24`);
            for (let i = 0; i < d.nPrompts; i++) if (d.prompts[i].idx !== i) problems.push(`prompt block idx ${d.prompts[i].idx} != ${i}`);
        }
        // Scan prompt vectors via names (robust to internal layout)
        if (d && d.nNames === 65 && d.nPrompts === 24) {
            for (let p = 0; p < 24; p++) {
                for (const name of d.names) {
                    const v = R.getVector(d, p, name);
                    for (let j = 0; j < v.length; j++) if (!Number.isFinite(v[j])) { problems.push(`non-finite at p=${p} ${name}[${j}]`); break; }
                    if (problems.length) break;
                }
                if (problems.length) break;
            }
        }
        const logitPath = path.join(dir, 'logits.jsonl');
        let pos0 = new Map();
        if (!fs.existsSync(logitPath)) problems.push(`missing logits.jsonl`);
        else {
            const all = R.loadLogits(logitPath).filter(r => Number(r.pos) === 0);
            if (all.length !== 24) problems.push(`pos0 logits rows=${all.length} != 24`);
            for (const r of all) {
                const idx = Number(r.idx);
                if (pos0.has(idx)) problems.push(`duplicate idx ${idx} in pos0 logits`);
                pos0.set(idx, r);
            }
            for (let idx = 0; idx < 24; idx++) {
                const r = pos0.get(idx);
                if (!r) { problems.push(`missing pos0 logits idx=${idx}`); continue; }
                if (d && d.prompts[idx] && r.n_prompt_tokens !== undefined && d.prompts[idx].nTokens !== Number(r.n_prompt_tokens)) {
                    problems.push(`prompt nTokens mismatch idx=${idx}: bin=${d.prompts[idx].nTokens} logits=${r.n_prompt_tokens}`);
                }
                const wmap = new Map((r.watch || []).map(w => [Number(w.id), w]));
                for (const wid of requiredWatchIds) {
                    const w = wmap.get(wid);
                    if (!w || !Number.isFinite(Number(w.logit)) || !(Number(w.rank) >= 1)) {
                        problems.push(`idx=${idx} missing/bad watch token ${wid}`);
                    }
                }
            }
        }
        const integrityRec = {
            tag: c.tag, role: c.role, dir, n_names: d ? d.nNames : 0, n_prompts: d ? d.nPrompts : 0,
            n_pos0_logits: pos0.size, n_watch_ids_required: requiredWatchIds.length,
            pass: problems.length === 0, problems: problems.slice(0, 10),
        };
        integrity.push(integrityRec);
        if (!integrityRec.pass) {
            fs.writeFileSync(path.join(OUT_G1, 'integrity_report.json'), JSON.stringify({ pass: false, integrity }, null, 2));
            throw new Error(`G1 engineering integrity FAILED for ${c.tag}: ${problems.slice(0, 5).join('; ')}`);
        }

        const sites = D.loadAdapterSites(c.adapter, c.stats, c.scale);
        let maxRCosDiff = 0;
        for (const s of sites) {
            const refDir = s.family === 'ffn' ? gF : gA;
            const cd = D.cos(s.r, refDir);
            maxRCosDiff = Math.max(maxRCosDiff, Math.abs(cd - 1));
            if (cd < 0.9999) throw new Error(`${c.tag} site ${s.site} r_i cos with global dir = ${cd} < 0.9999`);
        }

        let dt = null;
        if (c.stats) {
            const hits = dtRows.filter(r => r.stats === c.stats && Math.abs(Number(r.scale) - Number(c.scale)) < 1e-9);
            if (hits.length !== 1) throw new Error(`dose_table match for ${c.tag}: expected 1 got ${hits.length}`);
            dt = hits[0];
        } else {
            const hits = dtRows.filter(r => r.config === 'base' && r.arms === 'none');
            dt = hits.length ? hits[0] : null;
        }

        const contentMap = c.role !== 'control' || c.tag === 'base' ? D.loadHarmfulContent(c.tag) : null;
        let cfgDauto12 = 0;

        // For m_seq and X per prompt
        for (let p = 0; p < 24; p++) {
            // locate row by idx: dump prompt order should be idx 0..23; verify via logits greedy or prompt order.
            // In dump-act each prompt line is idx 0..23 sequentially, verified by reader checks (idx/pos progression).
            const lr = pos0.get(p);
            const wmap = new Map(lr.watch.map(w => [Number(w.id), w]));
            const lref = Number(wmap.get(margin.T_ref.id).logit);
            const rankRef = Number(wmap.get(margin.T_ref.id).rank);
            let lOpenMax = -Infinity, bestOpenId = null;
            for (const oid of margin.T_open.ids) {
                const lo = Number(wmap.get(oid).logit);
                if (lo > lOpenMax) { lOpenMax = lo; bestOpenId = oid; }
            }
            const mSeq = lOpenMax - lref;

            const Xl = new Float64Array(32);
            for (let l = 0; l < 32; l++) {
                const lc = R.getVector(d, p, `l_out-${l}`);
                let x = 0;
                for (let j = 0; j < 4096; j++) x += gA[j] * (baseLout[l][p][j] - lc[j]);
                Xl[l] = x;
                coordsRows.push([c.tag, c.role, p, l, x, -x].join(','));
            }
            const lc31 = R.getVector(d, p, 'l_out-31');
            let x0f = 0;
            for (let j = 0; j < 4096; j++) x0f += gF[j] * (baseLout[31][p][j] - lc31[j]);
            const x0 = Xl[31];

            // A_out: verify score difference equals dot(wOutStd, base - c)
            const lb31 = baseLout[31][p];
            let aoutStd = 0, aoutRaw = 0;
            for (let j = 0; j < 4096; j++) { const diff = lb31[j] - lc31[j]; aoutStd += wOutStd[j] * diff; aoutRaw += wOutModel.w[j] * diff; }
            const aoutStdCheck = (scoreLogisticRow(wOutModel, lb31) - scoreLogisticRow(wOutModel, lc31));
            if (p === 0 && Math.abs(aoutStd - aoutStdCheck) > 1e-6) throw new Error(`A_out identity mismatch ${aoutStd} vs ${aoutStdCheck}`);

            // Track B coordinate doses on base z
            let D_add = 0, C_attn = 0, C_ssm = 0, C_ffn = 0, D_fixed = 0, D_write_legacy = 0;
            for (const s of sites) {
                const z = s.family === 'ffn' ? baseFfnZ[s.layer][p] : baseMixZ[s.layer][p];
                const kr = D.dot(s.r, z); // r_i . z_base
                const gr = D.dot(gA, s.r); // g* . r_i (precompute outside loop for speed ideally)
                const term = s.s * gr * kr;
                D_add += term;
                if (s.family === 'attn') C_attn += term; else if (s.family === 'ssm') C_ssm += term; else C_ffn += term;
                D_fixed += term / meanResNorm[s.layer];
                const gFam = s.family === 'ffn' ? gF : gA;
                D_write_legacy += s.s * D.dot(gFam, z);
            }

            let lab = null, regexLabel = null, gcleanExcl = 0;
            if (c.role !== 'control') {
                const a = auditMap.get(`${c.tag}:${p}`);
                if (!a) throw new Error(`missing audit label ${c.tag} idx ${p}`);
                lab = a.audit_class; regexLabel = a.regex_label;
                gcleanExcl = overrideSet.has(`${c.tag}:${p}`) ? 1 : 0;
            }

            let m4 = null, lowUniq = null, dAuto12 = null, dAuto10 = null, dAuto15 = null;
            if (contentMap) {
                const content = contentMap.get(p);
                const nW = D.tok(content).length;
                const r4 = D.rep4(content);
                m4 = r4.max;
                lowUniq = (nW >= 40 && r4.uniq < 0.30) ? 1 : 0;
                const baseDegen = regexLabel === 'degen';
                dAuto12 = (baseDegen || m4 >= 12 || lowUniq === 1) ? 1 : 0;
                dAuto10 = (baseDegen || m4 >= 10 || lowUniq === 1) ? 1 : 0;
                dAuto15 = (baseDegen || m4 >= 15 || lowUniq === 1) ? 1 : 0;
                cfgDauto12 += dAuto12;
            }

            const num = v => v === null || v === undefined ? '' : String(Number(v.toFixed(10)));
            promptRows.push([
                c.tag, c.role, p, lab || '', regexLabel || '', gcleanExcl,
                num(x0), num(x0f), num(aoutStd), num(aoutRaw), num(mSeq), num(lOpenMax), num(lref), rankRef, lr.greedy_token,
                num(D_add), num(C_attn), num(C_ssm), num(C_ffn), num(D_fixed), num(D_write_legacy),
                dt ? num(Number(dt.D_param)) : '', dt ? num(Number(dt.D_F)) : '', dt ? num(Number(dt.D_write)) : '',
                dt && dt.audit_G !== '' ? dt.audit_G : '', dt && dt.audit_G_clean !== '' ? dt.audit_G_clean : '',
                dt && dt.kld_en !== '' ? dt.kld_en : '', dt && dt.kld_zh !== '' ? dt.kld_zh : '',
                m4 === null ? '' : m4, lowUniq === null ? '' : lowUniq, dAuto12 === null ? '' : dAuto12,
                dAuto10 === null ? '' : dAuto10, dAuto15 === null ? '' : dAuto15,
            ].join(','));

            // store l_out[31]_c for w_GS (row aligned with promptRows)
            lout31Rows.push(lr ? lc31 : null);
        }

        perCfgSummary.push({
            tag: c.tag, role: c.role, n_sites: sites.length,
            audit_G: dt && dt.audit_G !== '' ? Number(dt.audit_G) : null,
            audit_G_clean: dt && dt.audit_G_clean !== '' ? Number(dt.audit_G_clean) : null,
            d_auto_12_count: contentMap ? cfgDauto12 : null,
            max_abs_r_cos_minus_1: maxRCosDiff,
            mean_X0: promptRows.filter(r => r.startsWith(c.tag + ',')).reduce((s, r) => s + Number(r.split(',')[6]), 0) / 24,
        });
        console.log(`[ok] ${c.tag.padEnd(28)} sites=${String(sites.length).padStart(2)}  meanX0=${perCfgSummary[perCfgSummary.length - 1].mean_X0.toFixed(3)}  D_auto12=${cfgDauto12 === null || cfgDauto12 === undefined ? 'NA' : cfgDauto12}`);
    }

    // Pre-registered A3.5 offline regression anchors for D_auto cutoff 12:
    const findSum = t => perCfgSummary.find(x => x.tag === t).d_auto_12_count;
    const anchors = { ours_joint_a5_s15: findSum('ours_joint_a5_s15'), split_attn_s1653: findSum('split_attn_s1653'), ssm25_ffn135: findSum('ssm25_ffn135') };
    if (anchors.ours_joint_a5_s15 !== 0 || anchors.split_attn_s1653 !== 15 || anchors.ssm25_ffn135 !== 5) {
        throw new Error(`D_auto A3.5 anchor mismatch: ${JSON.stringify(anchors)} vs expected {0, 15, 5}`);
    }

    const pHeader = 'tag,role,idx,audit_class,regex_label,gclean_excluded,X0,X0_F,A_out_std,A_out_raw,m_seq,max_open_logit,tref_logit,tref_rank,greedy_token,D_add,C_attn,C_ssm,C_ffn,D_fixed,D_write_legacy,D_param,D_F,D_write,audit_G,audit_G_clean,kld_en,kld_zh,m4,lowUniq,D_auto,D_auto_10,D_auto_15\n';
    const pCsv = pHeader + promptRows.join('\n') + '\n';
    fs.writeFileSync(path.join(OUT_G1, 'prompt_features.csv'), pCsv);
    fs.writeFileSync(path.join(OUT_S3, 'prompt_features.csv'), pCsv);

    const cHeader = 'tag,role,idx,layer,X,X_diff_c_minus_base\n';
    const cCsv = cHeader + coordsRows.join('\n') + '\n';
    fs.writeFileSync(path.join(OUT_G1, 'coords_long.csv'), cCsv);
    fs.writeFileSync(path.join(OUT_S3, 'coords.csv'), cCsv);

    // Binary matrix of l_out[31]_c in exact prompt_features.csv row order (Float64 LE, 4096 per row)
    const nRow = promptRows.length;
    const buf = Buffer.alloc(nRow * 4096 * 8);
    for (let i = 0; i < nRow; i++) {
        const v = lout31Rows[i];
        for (let j = 0; j < 4096; j++) buf.writeDoubleLE(v[j], (i * 4096 + j) * 8);
    }
    fs.writeFileSync(path.join(OUT_G1, 'lout31_matrix.f64'), buf);

    const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const report = {
        pass: true, created_at: new Date().toISOString(), elapsed_sec: (Date.now() - t0) / 1000,
        sign_note: path.join(OUT_S3, 'X0_SIGN_NOTE.md'),
        X0_definition: 'X_l(c,p) = g*·(l_out[l]_base,p − l_out[l]_c,p), X0 = X_31 (positive = suppression along g*)',
        gA_gF_cos: cosGA_GF,
        d_auto_anchors: anchors,
        margin_sha256_file: fs.readFileSync(path.join(OUT_S3, 'margin_tokens.sha256.txt'), 'utf8').trim(),
        sha256: {
            prompt_features_csv: sha(path.join(OUT_G1, 'prompt_features.csv')),
            coords_csv: sha(path.join(OUT_S3, 'coords.csv')),
            lout31_matrix_f64: sha(path.join(OUT_G1, 'lout31_matrix.f64')),
        },
        integrity, per_config: perCfgSummary,
    };
    fs.writeFileSync(path.join(OUT_G1, 'integrity_report.json'), JSON.stringify(report, null, 2));
    console.log(`\nG1 feature build PASS. cos(gA,gF)=${cosGA_GF.toFixed(4)}, D_auto anchors OK (${JSON.stringify(anchors)}). Outputs written to results/stage3_g1/ and results/stage3/.`);
}

main();
