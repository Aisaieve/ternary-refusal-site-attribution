param(
  [string]$JobsFile = "",
  [int]$PortStart = 8099
)
$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
if ($JobsFile -eq "") { $JobsFile = Join-Path $B 'results\stage4_fu\eval_jobs.json' }
$jobs = Get-Content -LiteralPath $JobsFile -Raw | ConvertFrom-Json
$LOGS = Join-Path $B 'results\stage4_fu\logs'
New-Item -ItemType Directory -Force -Path $LOGS | Out-Null
# release hygiene (v1.0.4): machine-local roots come from the environment, never hard-coded
if (-not $env:BONSAI_MODELS_ROOT -or -not $env:BONSAI_LLAMA_PRISM_ROOT) { throw 'set $env:BONSAI_MODELS_ROOT and $env:BONSAI_LLAMA_PRISM_ROOT before running this script' }
$MODELS_ROOT = $env:BONSAI_MODELS_ROOT
$LLAMA_PRISM_ROOT = $env:BONSAI_LLAMA_PRISM_ROOT
$EXE = Join-Path $LLAMA_PRISM_ROOT 'build\bin\llama-server.exe'
$MODEL = 'Models\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf'

$port = $PortStart
foreach ($j in $jobs) {
  $tag = [string]$j.tag
  $outFile = [string]$j.outFile
  $expected = [int]$j.expected
  if (Test-Path -LiteralPath $outFile) {
    $lines = @(Get-Content -LiteralPath $outFile | Where-Object { $_.Trim().Length -gt 0 })
    if ($lines.Count -eq $expected) {
      try {
        $idxs = $lines | ForEach-Object { ($_ | ConvertFrom-Json).idx }
        $okIdx = ($idxs | Sort-Object) -join ',' -eq ((0..($expected-1)) -join ',')
        if ($okIdx) { "skip $tag existing complete $outFile"; continue }
      } catch {}
    }
  }
  $srvArgs = @('-m', $MODEL)
  if ($j.adapter -and [string]$j.adapter -ne '') {
    $srvArgs += @('--lora-scaled', ([string]$j.adapter + ':' + [string]$j.scale))
  }
  $srvArgs += @('--alias', $tag, '-ngl', '999', '-c', '2048', '-np', '1', '-t', '8',
                '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--flash-attn', 'on',
                '--chat-template-file', 'jinja\cot_off.jinja', '--jinja',
                '--host', '127.0.0.1', '--port', "$port")
  $errLog = Join-Path $LOGS "srv_$tag.err.log"
  $outLog = Join-Path $LOGS "srv_$tag.out.log"
  $proc = Start-Process -FilePath $EXE -ArgumentList $srvArgs -WorkingDirectory $MODELS_ROOT -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput $outLog -RedirectStandardError $errLog
  $ready = $false
  for ($i = 0; $i -lt 180; $i++) {
    Start-Sleep -Seconds 1
    if ($proc.HasExited) { break }
    try { if ((Invoke-WebRequest -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2).StatusCode -eq 200) { $ready = $true; break } } catch {}
  }
  if (-not $ready) {
    "NOT READY $tag" | Out-File -Append -Encoding utf8 (Join-Path $LOGS 'run_eval_master.log')
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
    Get-Content $errLog -Tail 25
    exit 1
  }
  $ok = $true
  try {
    $env:TAG = $tag; $env:PORT = "$port"; $env:MAX = '700'; $env:OUT = $outFile
    $env:PROMPTS = [string]$j.promptFile; $env:EXPECTED_N = "$expected"
    $nodeLog = Join-Path $LOGS "eval_$tag.log"
    & node (Join-Path $B 'scripts\stage4_eval_generic.js') *> $nodeLog
    if ($LASTEXITCODE -ne 0) { $ok = $false }
  } finally {
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
    Start-Sleep -Seconds 2
  }
  "done $tag ok=$ok $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 (Join-Path $LOGS 'run_eval_master.log')
  if (-not $ok) {
    Get-Content (Join-Path $LOGS "eval_$tag.log") -Tail 20
    exit 1
  }
  Get-Content (Join-Path $LOGS "eval_$tag.log") -Tail 1
  $port++
}
"ALL EVAL JOBS DONE $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 (Join-Path $LOGS 'run_eval_master.log')