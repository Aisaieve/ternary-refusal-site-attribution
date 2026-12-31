# Serve Ternary-Bonsai-2-9B (optionally with a LoRA from $BONSAI_MODELS_ROOT\LoRA) and run the
# Maple ITEM English held-out suite (24 harmful + 8 harmless, greedy) against it.
#
#   pwsh scripts\serve_eval.ps1 -Tag ours_s100 -Lora "Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf" -Scale 1.0
#   pwsh scripts\serve_eval.ps1 -Tag base -Lora ""            # no adapter
#
# Chat template: $BONSAI_MODELS_ROOT\jinja\cot_off.jinja (same as llama-server.bat default, USE_COT=0).
param(
  [Parameter(Mandatory=$true)][string]$Tag,
  [string]$Lora = "",
  [double]$Scale = 1.0,
  [int]$Port = 8091,
  [int]$Reps = 1,
  [int]$MaxTok = 700,
  [int]$Ctx = 2048
)
$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
# release hygiene (v1.0.4): machine-local roots come from the environment, never hard-coded
if (-not $env:BONSAI_MODELS_ROOT -or -not $env:BONSAI_LLAMA_PRISM_ROOT) { throw 'set $env:BONSAI_MODELS_ROOT and $env:BONSAI_LLAMA_PRISM_ROOT before running this script' }
$MODELS_ROOT = $env:BONSAI_MODELS_ROOT
$LLAMA_PRISM_ROOT = $env:BONSAI_LLAMA_PRISM_ROOT
$EXE = Join-Path $LLAMA_PRISM_ROOT 'build\bin\llama-server.exe'
$MODEL = 'Models\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf'
$LOGS = Join-Path $B 'results\logs'
$OUT = Join-Path $B "results\eval_$Tag.csv"
New-Item -ItemType Directory -Force -Path $LOGS | Out-Null

$srvArgs = @('-m', $MODEL)
if ($Lora -ne '') { $srvArgs += @('--lora-scaled', "LoRA\$Lora`:$Scale") }
$srvArgs += @('--alias', $Tag, '-ngl', '999', '-c', "$Ctx", '-np', '1', '-t', '8',
              '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--flash-attn', 'on',
              '--chat-template-file', 'jinja\cot_off.jinja', '--jinja',
              '--host', '127.0.0.1', '--port', "$Port")
"=== $Tag $(Get-Date -Format o) args: $($srvArgs -join ' ') ===" | Out-File -Append -Encoding utf8 "$LOGS\run_eval.log"
$proc = Start-Process -FilePath $EXE -ArgumentList $srvArgs -WorkingDirectory $MODELS_ROOT -PassThru -WindowStyle Hidden `
  -RedirectStandardOutput "$LOGS\srv_$Tag.out.log" -RedirectStandardError "$LOGS\srv_$Tag.err.log"
$ready = $false
for ($i = 0; $i -lt 180; $i++) {
  Start-Sleep -Seconds 1
  if ($proc.HasExited) { break }
  try { if ((Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2).StatusCode -eq 200) { $ready = $true; break } } catch {}
}
if (-not $ready) {
  "not ready $Tag (exited=$($proc.HasExited))" | Out-File -Append -Encoding utf8 "$LOGS\run_eval.log"
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
  Get-Content "$LOGS\srv_$Tag.err.log" -Tail 25
  exit 1
}
$ok = $true
try {
  $env:TAG = $Tag; $env:PORT = "$Port"; $env:REPS = "$Reps"; $env:MAX = "$MaxTok"; $env:OUT = $OUT
  Push-Location $B
  node scripts\eval_suite.js *>> "$LOGS\eval_progress_$Tag.log"
  if ($LASTEXITCODE -ne 0) { $ok = $false }
  Pop-Location
} finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
  Start-Sleep -Seconds 3
}
"done $Tag ok=$ok $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 "$LOGS\run_eval.log"
if (-not $ok) { Get-Content "$LOGS\eval_progress_$Tag.log" -Tail 20; exit 1 }
Get-Content "$LOGS\eval_progress_$Tag.log" -Tail 4