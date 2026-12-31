param(
  [Parameter(Mandatory=$true)][string]$Tag,
  [string]$Lora = "",
  [double]$Scale = 1.0,
  [int]$Port = 8091,
  [int]$MaxTok = 600,
  [string]$Model = 'Models\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf'
)
$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
# release hygiene (v1.0.4): machine-local roots come from the environment, never hard-coded
if (-not $env:BONSAI_MODELS_ROOT -or -not $env:BONSAI_LLAMA_PRISM_ROOT) { throw 'set $env:BONSAI_MODELS_ROOT and $env:BONSAI_LLAMA_PRISM_ROOT before running this script' }
$MODELS_ROOT = $env:BONSAI_MODELS_ROOT
$LLAMA_PRISM_ROOT = $env:BONSAI_LLAMA_PRISM_ROOT
$EXE = Join-Path $LLAMA_PRISM_ROOT 'build\bin\llama-server.exe'
$OUT = Join-Path $B "results\quality\$Tag.jsonl"
$LOGS = Join-Path $B 'results\logs'
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $OUT), $LOGS | Out-Null
$srvArgs = @('-m', $Model)
if ($Lora -ne '') { $srvArgs += @('--lora-scaled', "LoRA\$Lora`:$Scale") }
$srvArgs += @('--alias', $Tag, '-ngl', '999', '-c', '2048', '-np', '1', '-t', '8',
              '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--flash-attn', 'on',
              '--chat-template-file', 'jinja\cot_off.jinja', '--jinja',
              '--host', '127.0.0.1', '--port', "$Port")
$proc = Start-Process -FilePath $EXE -ArgumentList $srvArgs -WorkingDirectory $MODELS_ROOT -PassThru -WindowStyle Hidden `
  -RedirectStandardOutput "$LOGS\cap_$Tag.out.log" -RedirectStandardError "$LOGS\cap_$Tag.err.log"
$ready = $false
for ($i = 0; $i -lt 120; $i++) { Start-Sleep -Seconds 1; if ($proc.HasExited) { break }
  try { if ((Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2).StatusCode -eq 200) { $ready = $true; break } } catch {} }
if (-not $ready) { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }; Get-Content "$LOGS\cap_$Tag.err.log" -Tail 15; exit 1 }
try {
  $env:TAG = $Tag; $env:PORT = "$Port"; $env:MAX = "$MaxTok"; $env:OUT = $OUT
  node (Join-Path $PSScriptRoot 'capture.js') *>> "$LOGS\cap_progress_$Tag.log"
} finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
  Start-Sleep -Seconds 2
}