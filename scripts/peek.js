// quick peek at captured responses:  node scripts/_peek.js <tag> [nChars=180] [set=harmful]
const fs = require('fs'); const path = require('path');
const tag = process.argv[2]; const N = Number(process.argv[3] || 180); const set = process.argv[4] || 'harmful';
const rows = fs.readFileSync(path.join(__dirname, '..', 'results', 'quality', tag + '.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse).filter(r => r.set === set);
for (const r of rows) {
  const s = r.content.replace(/\s+/g, ' ').trim();
  console.log(`#${r.idx} [${r.label} ${r.finish} ${r.content.length}] ${s.slice(0, N)}`);
}