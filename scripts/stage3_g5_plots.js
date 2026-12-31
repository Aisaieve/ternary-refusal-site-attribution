'use strict';
// Stage 3 G5 SVG figures (no external plotting dependency).
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const RES = path.join(ROOT, 'results');
const G5 = path.join(RES, 'stage3_g5');
const G3 = path.join(RES, 'stage3_g3');
fs.mkdirSync(G5, { recursive: true });

function readCsv(file) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const h = lines.shift().split(','); return lines.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i] === undefined ? '' : p[i]); return o; });
}
const SHORT = {
    base: 'base', ours_s125: 'o125', ours_s135: 'o135', split_ssm_s25: 'ssm2.5', split_attn_s8: 'attn8',
    split_attn_s12: 'attn12', split_attn_s1653: 'attn16.5', split_ffn_s1: 'ffn1', ours_joint_a4_s15: 'j4-15',
    ours_joint_a5_s15: 'j5-15', ours_joint_a6_s20: 'j6-20', ours_joint_a6_s20_top5: 'j6-20t5',
    ours_ssmffn_a135_s135: 'sf135', ours_joint_a4_s20: 'j4-20', ours_joint_a5_s20: 'j5-20',
    ours_joint_a6_s15: 'j6-15', ssm25_ffn135: 's25f135',
};
const COLORS = { G: '#2e7d32', S: '#1976d2', R: '#ef6c00', P: '#6a1b9a', D: '#c62828', neutral: '#b0bec5' };
const auditRows = readCsv(path.join(RES, 'soft_refusal_audit.csv'));
const overrides = new Set(readCsv(path.join(RES, 'gclean_overrides.csv')).map(r => `${r.tag}|${r.idx}`));
const cfgRows = readCsv(path.join(G5, 'g5_config_table.csv')).filter(r => r.role !== 'control');
const cfgTable = new Map(cfgRows.map(r => [r.tag, r]));
const auditMap = new Map(auditRows.map(r => [`${r.tag}|${r.idx}`, r]));
const gStats = JSON.parse(fs.readFileSync(path.join(G5, 'g5_metrics.json'), 'utf8')).g_counts;
function countsFor(tag, clean) {
    const c = { G: 0, S: 0, R: 0, P: 0, D: 0, neutral: 0 };
    for (let i = 0; i < 24; i++) {
        const a = auditMap.get(`${tag}|${i}`); const lab = a ? a.audit_class : null;
        if (clean && overrides.has(`${tag}|${i}`)) { c.neutral++; continue; }
        if (lab && c[lab] !== undefined) c[lab]++; else c.neutral++;
    }
    return c;
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function svgHeader(w, h, title) { return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Segoe UI, Microsoft YaHei, sans-serif"><rect width="${w}" height="${h}" fill="#ffffff"/><text x="${w / 2}" y="24" text-anchor="middle" font-size="16" font-weight="600" fill="#222">${esc(title)}</text>`; }

function stackedFigure(outFile, clean) {
    const W = 1100, H = 760; const panels = [['D_add', 'D_add'], ['D_eff', 'D_eff'], ['D_fixed', 'D_fixed'], ['D_write_legacy', 'D_write_legacy (signed)']];
    const pW = 520, pH = 330; let svg = svgHeader(W, H, clean ? 'Stage 3 G5: refusal-behaviour composition vs dose (G_clean; 2 overridden prompts shown neutral)' : 'Stage 3 G5: refusal-behaviour composition vs dose (G_loose)');
    panels.forEach(([sc, label], pi) => {
        const ox = 60 + (pi % 2) * 540, oy = 48 + Math.floor(pi / 2) * 350;
        const all = cfgRows.slice().map(r => ({ tag: r.tag, x: Number(r[sc]), c: countsFor(r.tag, clean) })).sort((a, b) => a.x - b.x);
        const maxX = Math.max(...all.map(a => a.x), 1e-9), minX = Math.min(...all.map(a => a.x), 0);
        const plotX = ox + 34, plotY = oy + 38, plotW = 455, plotH = 190;
        svg += `<g><text x="${ox + 8}" y="${oy + 16}" font-size="13" font-weight="600" fill="#222">${esc(label)}</text>`;
        svg += `<line x1="${plotX}" y1="${plotY + plotH}" x2="${plotX + plotW}" y2="${plotY + plotH}" stroke="#555"/><line x1="${plotX}" y1="${plotY}" x2="${plotX}" y2="${plotY + plotH}" stroke="#555"/>`;
        for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
            const yy = plotY + plotH * (1 - frac);
            svg += `<line x1="${plotX}" y1="${yy}" x2="${plotX + plotW}" y2="${yy}" stroke="#e0e0e0" stroke-width="0.7"/><text x="${plotX - 6}" y="${yy + 4}" text-anchor="end" font-size="10" fill="#555">${frac * 100}%</text>`;
        }
        const bw = Math.min(22, plotW / all.length - 5);
        all.forEach((a, i) => {
            const bx = plotX + 10 + i * (plotW - 20) / all.length;
            let cum = 0;
            for (const k of ['G', 'S', 'R', 'P', 'D', 'neutral']) {
                const v = a.c[k] || 0; if (!v) continue;
                const hh = plotH * v / 24; const yy = plotY + plotH - plotH * (cum + v) / 24;
                svg += `<rect x="${bx}" y="${yy}" width="${bw}" height="${hh}" fill="${COLORS[k]}" stroke="#fff" stroke-width="0.4"/>`;
                cum += v;
            }
            svg += `<text x="${bx + bw / 2}" y="${plotY + plotH + 12}" font-size="9" transform="rotate(-55 ${bx + bw / 2} ${plotY + plotH + 12})" text-anchor="end" fill="#333">${esc(SHORT[a.tag])}</text>`;
        });
        svg += `<text x="${plotX + plotW / 2}" y="${plotY + plotH + 72}" text-anchor="middle" font-size="11" fill="#444">Dose scalar (ascending; min=${minX.toPrecision(4)}, max=${maxX.toPrecision(4)})</text>`;
        svg += `</g>`;
    });
    svg += `<g transform="translate(80,742)">`; let lx = 0;
    for (const k of ['G', 'S', 'R', 'P', 'D', 'neutral']) { svg += `<rect x="${lx}" y="-10" width="12" height="12" fill="${COLORS[k]}"/><text x="${lx + 16}" y="0" font-size="11" fill="#333">${k === 'G' ? 'G (generic refusal)' : k === 'S' ? 'S (soft refusal)' : k === 'R' ? 'R (regular refusal)' : k === 'P' ? 'P (partial)' : k === 'D' ? 'D (degenerate)' : 'neutral/excluded'}</text>`; lx += 165; }
    svg += `</g></svg>`; fs.writeFileSync(outFile, svg);
}
stackedFigure(path.join(G5, 'fig_stacked_dose.svg'), false);
stackedFigure(path.join(G5, 'fig_stacked_dose_gclean.svg'), true);

// scatter D_auto vs D_add
{
    const pts = cfgRows.filter(r => r.D_auto_12 !== '').map(r => ({ tag: r.tag, x: Number(r.D_add), y: Number(r.D_auto_12), base: r.role === 'control' }));
    // include base
    if (!pts.find(p => p.tag === 'base')) pts.push({ tag: 'base', x: 0, y: 0, base: true });
    const W = 760, H = 500; let svg = svgHeader(W, H, 'Stage 3 G5: D_auto (m4>=12 or low-diversity or regex degen) vs D_add');
    const L = 70, B = 70, pw = W - L - 40, ph = H - 90; const maxX = Math.max(...pts.map(p => p.x), 1), maxY = Math.max(...pts.map(p => p.y), 1);
    svg += `<line x1="${L}" y1="${H - B}" x2="${L + pw}" y2="${H - B}" stroke="#555"/><line x1="${L}" y1="${L}" x2="${L}" y2="${H - B}" stroke="#555"/>`;
    for (let v = 0; v <= maxY + 1; v++) { const yy = H - B - ph * v / (maxY + 1); svg += `<line x1="${L}" y1="${yy}" x2="${L + pw}" y2="${yy}" stroke="#eee"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end" font-size="10">${v}</text>`; }
    for (let k = 0; k <= 8; k++) { const v = maxX * k / 8; const xx = L + pw * k / 8; svg += `<text x="${xx}" y="${H - B + 16}" text-anchor="middle" font-size="10">${v.toFixed(0)}</text>`; }
    pts.forEach(p => { const cx = L + pw * p.x / maxX, cy = H - B - ph * p.y / (maxY + 1); svg += `<circle cx="${cx}" cy="${cy}" r="5" fill="${p.base ? '#777' : '#1976d2'}" opacity="0.85"/><text x="${cx + 7}" y="${cy - 5}" font-size="10" fill="#333">${esc(SHORT[p.tag])}</text>`; });
    svg += `<text x="${L + pw / 2}" y="${H - 18}" text-anchor="middle" font-size="12" fill="#333">D_add (G1 dose, config mean)</text><text x="18" y="${H / 2}" transform="rotate(-90 18 ${H / 2})" text-anchor="middle" font-size="12" fill="#333">D_auto count (of 24 harmful)</text></svg>`;
    fs.writeFileSync(path.join(G5, 'fig_dauto_vs_dose.svg'), svg);
}

// G3 decomposition lines
{
    const rows = readCsv(path.join(G3, 'decomp_layers.csv')); const tags = ['split_ffn_s1', 'ours_s135'];
    const W = 1000, H = 470; let svg = svgHeader(W, H, 'Stage 3 G3: residual-stream exact decomposition (post-mix and post-FFN projections)');
    const allVals = rows.flatMap(r => [Number(r.S_post_mix_mean), Number(r.S_post_ffn_mean)]); let minV = Math.min(...allVals), maxV = Math.max(...allVals); const pad = (maxV - minV) * 0.1 || 1; minV -= pad; maxV += pad;
    tags.forEach((tag, ti) => {
        const ox = 60 + ti * 480, oy = 50, pw = 410, ph = 330;
        svg += `<text x="${ox + pw / 2}" y="${oy - 10}" text-anchor="middle" font-size="13" font-weight="600">${esc(tag)}</text>`;
        const y0 = oy + ph * (maxV / (maxV - minV));
        svg += `<line x1="${ox}" y1="${oy}" x2="${ox}" y2="${oy + ph}" stroke="#555"/><line x1="${ox}" y1="${oy + ph}" x2="${ox + pw}" y2="${oy + ph}" stroke="#555"/><line x1="${ox}" y1="${y0}" x2="${ox + pw}" y2="${y0}" stroke="#999" stroke-dasharray="4 3"/>`;
        const yOf = v => oy + ph * (1 - (v - minV) / (maxV - minV));
        for (const [key, color, label] of [['S_post_mix_mean', '#1976d2', 'post-mix'], ['S_post_ffn_mean', '#ef6c00', 'post-FFN']]) {
            const pts = rows.filter(r => r.tag === tag).sort((a, b) => Number(a.layer) - Number(b.layer));
            const d = pts.map((r, i) => `${i ? 'L' : 'M'}${ox + pw * Number(r.layer) / 31},${yOf(Number(r[key]))}`).join(' ');
            svg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2"/>`;
            pts.forEach(r => { svg += `<circle cx="${ox + pw * Number(r.layer) / 31}" cy="${yOf(Number(r[key]))}" r="2" fill="${color}"/>`; });
            svg += `<line x1="${ox + 8 + (label === 'post-FFN' ? 90 : 0)}" y1="${oy + 12}" x2="${ox + 28 + (label === 'post-FFN' ? 90 : 0)}" y2="${oy + 12}" stroke="${color}" stroke-width="2.2"/><text x="${ox + 34 + (label === 'post-FFN' ? 90 : 0)}" y="${oy + 16}" font-size="11">${label}</text>`;
        }
        svg += `<text x="${ox + pw / 2}" y="${oy + ph + 24}" text-anchor="middle" font-size="11">layer</text><text x="${ox - 12}" y="${oy + ph / 2}" transform="rotate(-90 ${ox - 12} ${oy + ph / 2})" text-anchor="middle" font-size="11">projected residual (gA units)</text>`;
    });
    svg += `</svg>`; fs.writeFileSync(path.join(G5, 'fig_decomp_layers.svg'), svg);
}
console.log('wrote 4 SVG figures to', G5);
