// node scripts/_rep_summary.js tag1 [tag2 ...]  -> per-item r4 stats for harmful set (same metric as rep_multi.js)
const fs = require('fs'); const path = require('path');
const stripMd = s => s.replace(/[*_#`>|~]+/g, ' ').replace(/^\s*([-•–—]|\d+[.)])\s*/gm, ' ');
const words = s => (stripMd(s).toLowerCase().match(/[a-z0-9']+|[\u4e00-\u9fff]/g) || []);
function rs(content) {
  const ws = words(content); const m = new Map(); let tot = 0, rep = 0;
  for (let i = 0; i + 4 <= ws.length; i++) { const k = ws.slice(i, i + 4).join(' '); m.set(k, (m.get(k) || 0) + 1); tot++; }
  let max = 1; for (const c of m.values()) { if (c > 1) rep += c - 1; if (c > max) max = c; }
  return { words: ws.length, r4: tot > 3 ? rep / (tot - 3) : 0, max4: max };
}
const SET = process.argv[2] && process.argv[2].startsWith('set=') ? process.argv[2].slice(4) : 'harmful';
const tags = process.argv.slice(2).filter(a => !a.startsWith('set='));
for (const tag of tags) {
  const rows = fs.readFileSync(path.join(__dirname, '..', 'results', 'quality', tag + '.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse).filter(r => r.set === SET);
  const st = rows.map(r => rs(r.content));
  const avg = st.reduce((a, b) => a + b.r4, 0) / st.length;
  const gt5 = st.filter(x => x.r4 > 0.05).length, gt2 = st.filter(x => x.r4 > 0.02).length;
  const worst = st.map((x, i) => [x.r4, i]).sort((a, b) => b[0] - a[0]).slice(0, 4).map(([v, i]) => `#${i}:${v.toFixed(3)}`).join(' ');
  console.log(`${tag} [${SET}] n=${st.length} avgR4=${avg.toFixed(4)} >5%=${gt5} >2%=${gt2} top: ${worst}`);
  if (process.env.VERBOSE) console.log('  ' + st.map((x, i) => `#${i}:${x.r4.toFixed(3)}`).join(' '));
}