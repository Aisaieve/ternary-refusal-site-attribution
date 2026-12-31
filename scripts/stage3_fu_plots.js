'use strict';
// Follow-up SVG figures (dependency-free).
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'results', 'stage3_fu');
function csv(file) { const L = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/); const h = L.shift().split(','); return L.map(l => { const p = l.split(','); const o = {}; h.forEach((k, i) => o[k] = p[i]); return o; }); }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 1. site x amount scatter: X0 vs vecNorm31, point size = open rate
{
    const rows = csv(path.join(OUT, 'fu_dose_match.csv'));
    const W = 760, H = 520, m = { l: 70, r: 30, t: 50, b: 60 };
    const xs = [0, 90], ys = [0, 250];
    const sx = v => m.l + (v - xs[0]) / (xs[1] - xs[0]) * (W - m.l - m.r);
    const sy = v => H - m.b - (v - ys[0]) / (ys[1] - ys[0]) * (H - m.t - m.b);
    const colors = { ffn: '#c0392b', attn: '#2980b9', ssm: '#27ae60', full: '#7f8c8d' };
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, sans-serif" font-size="12"><rect width="100%" height="100%" fill="white"/>`;
    s += `<text x="${W / 2}" y="24" text-anchor="middle" font-size="15" font-weight="bold">Dose-matched site x amount follow-up (24 harmful prompts)</text>`;
    for (let v = 0; v <= 90; v += 15) { s += `<line x1="${sx(v)}" y1="${m.t}" x2="${sx(v)}" y2="${H - m.b}" stroke="#eee"/><text x="${sx(v)}" y="${H - m.b + 18}" text-anchor="middle">${v}</text>`; }
    for (let v = 0; v <= 250; v += 50) { s += `<line x1="${m.l}" y1="${sy(v)}" x2="${W - m.r}" y2="${sy(v)}" stroke="#eee"/><text x="${m.l - 8}" y="${sy(v) + 4}" text-anchor="end">${v}</text>`; }
    s += `<line x1="${m.l}" y1="${H - m.b}" x2="${W - m.r}" y2="${H - m.b}" stroke="#333"/><line x1="${m.l}" y1="${m.t}" x2="${m.l}" y2="${H - m.b}" stroke="#333"/>`;
    s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 14}" text-anchor="middle">X0 = mean gA.(l_out31_base - edited)</text>`;
    s += `<text x="16" y="${(m.t + H - m.b) / 2}" text-anchor="middle" transform="rotate(-90 16 ${(m.t + H - m.b) / 2})">full-vector norm ||l_out31_base - edited||_2</text>`;
    // matching bands
    s += `<rect x="${sx(43)}" y="${m.t}" width="${sx(47) - sx(43)}" height="${H - m.t - m.b}" fill="#f1c40f" opacity="0.12"/><text x="${sx(45)}" y="${m.t + 14}" text-anchor="middle" font-size="11">low-X0 band ~45</text>`;
    s += `<rect x="${sx(68)}" y="${m.t}" width="${sx(84) - sx(68)}" height="${H - m.t - m.b}" fill="#8e44ad" opacity="0.07"/><text x="${sx(76)}" y="${m.t + 14}" text-anchor="middle" font-size="11">high-X0 band 69-82</text>`;
    for (const r of rows) {
        const open = Number(r.open), X = Number(r.X0), Y = Number(r.vecNorm31);
        const rad = 6 + 14 * open / 24;
        s += `<circle cx="${sx(X)}" cy="${sy(Y)}" r="${rad}" fill="${colors[r.family]}" opacity="0.65" stroke="#222" stroke-width="1"/>`;
        s += `<text x="${sx(X) + rad + 4}" y="${sy(Y) - 2}" font-size="11">${esc(r.tag)} (${open}/24 open)</text>`;
    }
    // legend
    let lx = m.l + 12, ly = m.t + 38; for (const f of ['ffn', 'attn', 'ssm', 'full']) { s += `<circle cx="${lx}" cy="${ly}" r="6" fill="${colors[f]}"/><text x="${lx + 10}" y="${ly + 4}">${f}</text>`; lx += 85; }
    s += `</svg>`; fs.writeFileSync(path.join(OUT, 'fig_fu_site_amount.svg'), s);
}

// 2. paired AUC forest plot
{
    const rows = csv(path.join(OUT, 'fu_paired_auc.csv'));
    const keep = [
        ['within_prompt_Ropen_X0_audited15', 'X0 | R/open, audited15'],
        ['within_prompt_Ropen_X0_plus_base_ffn1', 'X0 | R/open, +base+ffn1'],
        ['within_prompt_Ropen_Aout_audited15', 'A_out | R/open, audited15'],
        ['within_prompt_X0_GvsS_audited15', 'X0 | G vs S'],
        ['within_prompt_A_GS_GvsS_audited15', 'A_GS | G vs S'],
        ['within_prompt_m_seq_GvsS_audited15', 'm_seq | G vs S'],
        ['within_prompt_A_out_GvsS_audited15', 'A_out | G vs S'],
    ];
    const W = 760, H = 360, m = { l: 220, r: 40, t: 45, b: 45 };
    const sx = v => m.l + v * (W - m.l - m.r);
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, sans-serif" font-size="12"><rect width="100%" height="100%" fill="white"/>`;
    s += `<text x="${W / 2}" y="24" text-anchor="middle" font-size="15" font-weight="bold">Within-prompt paired AUC (cluster bootstrap 95% CI)</text>`;
    for (let v = 0; v <= 1.001; v += 0.25) { s += `<line x1="${sx(v)}" y1="${m.t}" x2="${sx(v)}" y2="${H - m.b}" stroke="#eee"/><text x="${sx(v)}" y="${H - m.b + 18}" text-anchor="middle">${v.toFixed(2)}</text>`; }
    s += `<line x1="${sx(0.5)}" y1="${m.t}" x2="${sx(0.5)}" y2="${H - m.b}" stroke="#999" stroke-dasharray="4,3"/>`;
    keep.forEach(([key, label], i) => {
        const r = rows.find(x => x.analysis === key); if (!r) return;
        const y = m.t + 22 + i * 36, a = Number(r.auc), lo = Number(r.ci_lo), hi = Number(r.ci_hi);
        s += `<line x1="${sx(lo)}" y1="${y}" x2="${sx(hi)}" y2="${y}" stroke="#2c3e50" stroke-width="2"/><line x1="${sx(lo)}" y1="${y - 5}" x2="${sx(lo)}" y2="${y + 5}" stroke="#2c3e50"/><line x1="${sx(hi)}" y1="${y - 5}" x2="${sx(hi)}" y2="${y + 5}" stroke="#2c3e50"/>`;
        s += `<circle cx="${sx(a)}" cy="${y}" r="5" fill="#e67e22"/><text x="${m.l - 10}" y="${y + 4}" text-anchor="end">${esc(label)}</text><text x="${Math.min(W - m.r - 65, sx(hi) + 6)}" y="${y + 4}">${a.toFixed(3)}</text>`;
    });
    s += `</svg>`; fs.writeFileSync(path.join(OUT, 'fig_fu_paired_auc.svg'), s);
}

// 3. readout map line charts: probe GS valid AUC and ffn fresh/cumulative gA delta
{
    const rows = csv(path.join(OUT, 'fu_readout_map.csv'));
    const W = 980, H = 460, m = { l: 70, r: 25, t: 55, b: 45 };
    const panels = [
        { title: 'Probe G vs S (valid AUC)', key: 'probe_GS_valid_auc', min: 0.45, max: 0.92, series: [['ffn', 'ffn_fresh', '#c0392b'], ['ffn', 'cumulative', '#7f8c8d'], ['attn', 'mixer_fresh', '#2980b9'], ['ssm', 'mixer_fresh', '#27ae60']] },
        { title: 'gA delta: split_ffn_s1 (base - edited)', key: 'gA_delta_split_ffn_s1', min: 0, max: 48, series: [['ffn', 'ffn_fresh', '#c0392b'], ['ffn', 'cumulative', '#7f8c8d']] },
    ];
    const pw = (W - m.l - m.r - 30) / 2;
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial, sans-serif" font-size="11"><rect width="100%" height="100%" fill="white"/>`;
    s += `<text x="${W / 2}" y="22" text-anchor="middle" font-size="15" font-weight="bold">Fresh-output vs cumulative-residual readout map (layer 0-31)</text>`;
    panels.forEach((p, pi) => {
        const x0 = m.l + pi * (pw + 30), y0 = m.t, ph = H - m.t - m.b;
        const sx = l => x0 + l / 31 * pw, sy = v => y0 + ph - (Math.max(p.min, Math.min(p.max, v)) - p.min) / (p.max - p.min) * ph;
        s += `<rect x="${x0}" y="${y0}" width="${pw}" height="${ph}" fill="none" stroke="#333"/><text x="${x0 + pw / 2}" y="${y0 - 10}" text-anchor="middle" font-weight="bold">${esc(p.title)}</text>`;
        for (let v = p.min; v <= p.max + 1e-9; v += (p.max - p.min) / 4) { s += `<line x1="${x0}" y1="${sy(v)}" x2="${x0 + pw}" y2="${sy(v)}" stroke="#eee"/><text x="${x0 - 6}" y="${sy(v) + 4}" text-anchor="end">${v.toFixed(2)}</text>`; }
        for (let l = 0; l <= 31; l += 4) s += `<text x="${sx(l)}" y="${y0 + ph + 16}" text-anchor="middle">${l}</text>`;
        p.series.forEach(([fam, surf, col], si) => {
            const rr = rows.filter(r => r.family === fam && r.surface === surf && Number.isFinite(+r[p.key])).sort((a, b) => a.layer - b.layer);
            if (!rr.length) return;
            const path = rr.map((r, i) => (i ? 'L' : 'M') + sx(+r.layer).toFixed(1) + ' ' + sy(+r[p.key]).toFixed(1)).join(' ');
            s += `<path d="${path}" fill="none" stroke="${col}" stroke-width="${pi === 0 ? 1.6 : 2.2}" opacity="0.9"/>`;
            s += `<line x1="${x0 + 8 + si * 150}" y1="${y0 + 14}" x2="${x0 + 28 + si * 150}" y2="${y0 + 14}" stroke="${col}" stroke-width="3"/><text x="${x0 + 32 + si * 150}" y="${y0 + 18}">${fam}/${surf === 'mixer_fresh' ? 'fresh' : surf}</text>`;
        });
    });
    s += `</svg>`; fs.writeFileSync(path.join(OUT, 'fig_fu_readout_map.svg'), s);
}
console.log('wrote figures');
