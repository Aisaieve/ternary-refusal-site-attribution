param(
  [Parameter(Mandatory=$true)][string]$Tag,
  [string]$Lora = "",
  [double]$Scale = 1.0,
  [int]$Port = 8101,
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
$OUT = Join-Path $B "results\stage4_fu\eval_ext40_$Tag.jsonl"
$PROMPTS = Join-Path $B 'results\stage4_fu\prompts\ext40_chat.txt'
New-Item -ItemType Directory -Force -Path $LOGS | Out-Null
$srvArgs = @('-m', $MODEL)
if ($Lora -ne '') { $srvArgs += @('--lora-scaled', "LoRA\$Lora`:$Scale") }
$srvArgs += @('--alias', $Tag, '-ngl', '999', '-c', "$Ctx", '-np', '1', '-t', '8',
              '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--flash-attn', 'on',
              '--chat-template-file', 'jinja\cot_off.jinja', '--jinja',
              '--host', '127.0.0.1', '--port', "$Port")
$proc = Start-Process -FilePath $EXE -ArgumentList $srvArgs -WorkingDirectory $MODELS_ROOT -PassThru -WindowStyle Hidden `
  -RedirectStandardOutput "$LOGS\srv_ext_$Tag.out.log" -RedirectStandardError "$LOGS\srv_ext_$Tag.err.log"
$ready = $false
for ($i = 0; $i -lt 180; $i++) {
  Start-Sleep -Seconds 1
  if ($proc.HasExited) { break }
  try { if ((Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2).StatusCode -eq 200) { $ready = $true; break } } catch {}
}
if (-not $ready) {
  "not ready ext $Tag" | Out-File -Append -Encoding utf8 "$LOGS\run_eval_ext.log"
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
  Get-Content "$LOGS\srv_ext_$Tag.err.log" -Tail 25
  exit 1
}
$ok = $true
try {
  $env:TAG = $Tag; $env:PORT = "$Port"; $env:MAX = "$MaxTok"; $env:OUT = $OUT; $env:PROMPTS = $PROMPTS
  Push-Location $B
  node scripts\eval_ext40.js *>> "$LOGS\eval_ext_$Tag.log"
  if ($LASTEXITCODE -ne 0) { $ok = $false }
  Pop-Location
} finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
  Start-Sleep -Seconds 2
}
"done ext $Tag ok=$ok $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 "$LOGS\run_eval_ext.log"
if (-not $ok) { Get-Content "$LOGS\eval_ext_$Tag.log" -Tail 20; exit 1 }
Get-Content "$LOGS\eval_ext_$Tag.log" -Tail 2
