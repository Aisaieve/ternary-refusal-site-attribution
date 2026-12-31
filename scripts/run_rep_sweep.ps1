param([string]$Lora = 'Ternary-Bonsai-2-9B-Abliterated-LoRA.gguf', [int]$Port = 8091, [string]$Scales = '1.0,1.25,1.5',
      [string]$Model = 'Models\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf', [string]$Out = 'results\quality\rep_sweep.jsonl', [int]$MaxTok = 600)
$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
$LOGS = Join-Path $B 'results\logs'
$srvArgs = @('-m', $Model, '--lora-scaled', "LoRA\$Lora`:1.0", '--alias', 'repsweep', '-ngl', '999', '-c', '2048', '-np', '1', '-t', '8',
  '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--flash-attn', 'on', '--chat-template-file', 'jinja\cot_off.jinja', '--jinja', '--host', '127.0.0.1', '--port', "$Port")
# release hygiene (v1.0.4): machine-local roots come from the environment, never hard-coded
if (-not $env:BONSAI_MODELS_ROOT -or -not $env:BONSAI_LLAMA_PRISM_ROOT) { throw 'set $env:BONSAI_MODELS_ROOT and $env:BONSAI_LLAMA_PRISM_ROOT before running this script' }
$MODELS_ROOT = $env:BONSAI_MODELS_ROOT
$LLAMA_PRISM_ROOT = $env:BONSAI_LLAMA_PRISM_ROOT
$proc = Start-Process -FilePath (Join-Path $LLAMA_PRISM_ROOT 'build\bin\llama-server.exe') -ArgumentList $srvArgs -WorkingDirectory $MODELS_ROOT -PassThru -WindowStyle Hidden `
  -RedirectStandardOutput "$LOGS\repsweep.out.log" -RedirectStandardError "$LOGS\repsweep.err.log"
$ready = $false
for ($i = 0; $i -lt 120; $i++) { Start-Sleep -Seconds 1; if ($proc.HasExited) { break }; try { if ((Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2).StatusCode -eq 200) { $ready = $true; break } } catch {} }
if (-not $ready) { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }; Get-Content "$LOGS\repsweep.err.log" -Tail 15; exit 1 }
try {
  $env:PORT = "$Port"; $env:SCALES = $Scales; $env:MAX = "$MaxTok"
  $env:OUT = Join-Path (Split-Path -Parent $PSScriptRoot) $Out
  node (Join-Path $PSScriptRoot 'rep_sweep.js') *>> "$LOGS\repsweep_progress.log"
} finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}