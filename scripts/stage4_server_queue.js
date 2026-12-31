'use strict';
// Robust sequential server-evaluation queue for FU24 + AdvExt40 jobs.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

if (!process.env.BONSAI_ROOT || !process.env.BONSAI_MODELS_ROOT || !process.env.BONSAI_LLAMA_PRISM_ROOT) {
  throw new Error('set BONSAI_ROOT, BONSAI_MODELS_ROOT and BONSAI_LLAMA_PRISM_ROOT');
}
const B = process.env.BONSAI_ROOT;
const D = process.env.BONSAI_MODELS_ROOT;
const EXE = path.join(process.env.BONSAI_LLAMA_PRISM_ROOT, 'build', 'bin', 'llama-server.exe');
const MODEL = 'Models\\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf';
const LOGS = path.join(B, 'results', 'stage4_fu', 'logs');
fs.mkdirSync(LOGS, { recursive: true });
const STATUS = path.join(LOGS, 'node_queue_status.log');
function log(msg) { const line = `[${new Date().toISOString()}] ${msg}\n`; fs.appendFileSync(STATUS, line); console.log(line.trim()); }

const jobs = JSON.parse(fs.readFileSync(path.join(B, 'results', 'stage4_fu', 'eval_jobs.json'), 'utf8'));

function isComplete(outFile, expected) {
    if (!fs.existsSync(outFile)) return false;
    const lines = fs.readFileSync(outFile, 'utf8').split(/\r?\n/).filter(x => x.trim());
    if (lines.length !== expected) return false;
    try {
        const idxs = new Set(lines.map(l => JSON.parse(l).idx));
        return idxs.size === expected;
    } catch { return false; }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function waitHealth(port, child, timeoutMs = 60000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
        if (child.exitCode !== null || child.signalCode !== null) return false;
        try {
            const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
            if (r.ok) { const j = await r.json(); if (j.status === 'ok') return true; }
        } catch {}
        await sleep(1000);
    }
    return false;
}

function killTreeAndCheck(child) {
    try { if (child.exitCode === null && child.signalCode === null) child.kill(); } catch {}
    // Also kill by exact image name only if its command line port matches our range 8099..8102 (safety)
}

async function runOne(j, attempt, port) {
    const cleanTag = j.tag.startsWith('ext40_') ? j.tag.slice(6) : j.tag;
    // Exact flags aligned with user serve_eval_fu.ps1 and FU_PREREG F3.4 (cot_off.jinja)
    const args = ['-m', MODEL];
    if (j.adapter && String(j.adapter) !== 'null') {
        args.push('--lora-scaled', `${j.adapter}:${j.scale}`);
    }
    args.push('--alias', cleanTag, '-ngl', '999', '-c', '2048', '-np', '1', '-t', '8',
        '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--flash-attn', 'on',
        '--chat-template-file', 'jinja\\cot_off.jinja', '--jinja',
        '--host', '127.0.0.1', '--port', String(port));
    const srvOut = fs.openSync(path.join(LOGS, `srv_${j.tag}.out.log`), 'a');
    const srvErr = fs.openSync(path.join(LOGS, `srv_${j.tag}.err.log`), 'a');
    const child = spawn(EXE, args, { cwd: D, stdio: ['ignore', srvOut, srvErr], windowsHide: true });
    let srvExitInfo = '';
    child.on('exit', (code, sig) => { srvExitInfo = `code=${code} sig=${sig}`; });
    const up = await waitHealth(port, child, 60000);
    if (!up) {
        log(`UP-FAIL ${j.tag} attempt=${attempt} port=${port} ${srvExitInfo}`);
        killTreeAndCheck(child);
        try { fs.closeSync(srvOut); fs.closeSync(srvErr); } catch {}
        await sleep(3000);
        return false;
    }
    log(`START ${j.tag} attempt=${attempt} port=${port} pid=${child.pid}`);
    const evalLogFd = fs.openSync(path.join(LOGS, `eval_${j.tag}.log`), 'w');
    const ev = spawn(process.execPath, [path.join(B, 'scripts', 'stage4_eval_generic.js')], {
        cwd: B,
        stdio: ['ignore', evalLogFd, evalLogFd],
        env: { ...process.env, TAG: cleanTag, PORT: String(port), MAX: '700', OUT: j.outFile, PROMPTS: j.promptFile, EXPECTED_N: String(j.expected) },
    });
    const evalCode = await new Promise(res => { ev.on('exit', (code) => res(code)); });
    try { fs.closeSync(evalLogFd); } catch {}
    killTreeAndCheck(child);
    // Ensure server process terminated (poll exit)
    for (let k = 0; k < 15 && child.exitCode === null && child.signalCode === null; k++) await sleep(500);
    try { fs.closeSync(srvOut); fs.closeSync(srvErr); } catch {}
    await sleep(2000);
    const ok = evalCode === 0 && isComplete(j.outFile, Number(j.expected));
    log(`END ${j.tag} attempt=${attempt} evalExit=${evalCode} serverExit=${srvExitInfo} complete=${ok}`);
    return ok;
}

(async () => {
    log(`QUEUE START nJobs=${jobs.length}`);
    // Clean orphan llama-server on our ports 8099-8102
    try { execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='llama-server.exe'" | Where-Object { $_.CommandLine -match '--port 81(0[0-2])' -or $_.CommandLine -match '--port 8099' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`], { stdio: 'ignore' }); } catch {}
    for (let pass = 1; pass <= 3; pass++) {
        for (let i = 0; i < jobs.length; i++) {
            const j = jobs[i];
            if (isComplete(j.outFile, Number(j.expected))) continue;
            const ok = await runOne(j, pass, 8099 + (pass - 1));
            if (!ok) log(`JOB STILL INCOMPLETE after pass ${pass}: ${j.tag}`);
        }
        const rem = jobs.filter(j => !isComplete(j.outFile, Number(j.expected)));
        log(`PASS ${pass} END remaining=${rem.length}${rem.length ? ' tags=' + rem.map(r => r.tag).join(',') : ''}`);
        if (rem.length === 0) break;
    }
    log(`QUEUE ALL DONE`);
})();