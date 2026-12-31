// inspect qwen35 PTQ1_0 model structure: blocks, dims, sites, hadamard meta
const C = require('./common');
const f = process.argv[2];
const M = C.parseGGUF(f);
const g = k => M.kv.get('qwen35.' + k) !== undefined ? M.kv.get('qwen35.' + k) : M.kv.get(k);
console.log('==', f);
console.log('arch', M.kv.get('general.architecture'), 'name', M.kv.get('general.name'));
console.log('block_count', g('block_count'), 'embd', g('embedding_length'), 'ff', g('feed_forward_length'), 'head', g('attention.head_count'), 'kv', g('attention.head_count_kv'));
console.log('ssm: dt_rank', g('ssm.time_step_rank'), 'group_count', g('ssm.group_count'), 'inner', g('ssm.inner_size'), 'state', g('ssm.state_size'), 'conv', g('ssm.conv_kernel'));
const hm = C.hadamardMeta(M);
console.log('hadamard blockSize', hm.blockSize, 'gdn_v_grouped', hm.gdnVGrouged, 'sign widths', [...hm.signs.keys()], 'ver', hm.version);
const sites = { attn_output: [], ssm_out: [], ffn_down: [] };
const otherTypes = new Map();
let n = 0;
for (const [name, t] of M.tensors) {
  n++;
  if (name.includes('.attn_output.')) sites.attn_output.push([name, t.dims.join('x'), t.type]);
  if (name.includes('.ssm_out.')) sites.ssm_out.push([name, t.dims.join('x'), t.type]);
  if (name.includes('.ffn_down.')) sites.ffn_down.push([name, t.dims.join('x'), t.type]);
  otherTypes.set(t.type, (otherTypes.get(t.type) || 0) + 1);
}
console.log('tensors', n, 'types', [...otherTypes]);
for (const k of Object.keys(sites)) {
  const ls = sites[k].map(s => +s[0].match(/blk\.(\d+)/)[1]).sort((a, b) => a - b);
  console.log(` ${k}: ${sites[k].length} [${ls.join(',')}] dims ${sites[k][0][1]} type ${sites[k][0][2]}`);
}
const lin = [...M.tensors].filter(([, t]) => t.type === 143).map(([n]) => n.replace(/blk\.\d+\./, 'blk.N.'));
const cnt = {}; for (const l of lin) cnt[l] = (cnt[l] || 0) + 1;
console.log('PTQ1_0 tensor kinds:', cnt);