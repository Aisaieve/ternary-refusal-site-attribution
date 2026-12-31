param(
  [Parameter(Mandatory=$true)][string]$Tag,
  [Parameter(Mandatory=$true)][string]$Lora,
  [double]$Scale = 1.0,
  [string]$Scales = '1.0',
  [int]$Reps = 1,
  [int]$Port = 8091
)
$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
$LOGS = Join-Path $B 'results\logs'
$OUT = Join-Path $B "results\quality\rep_multi_$Tag.jsonl"
$srvArgs = @('-m', 'Models\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf', '--lora-scaled', "LoRA\$Lora`:$Scale", '--alias', $Tag, '-ngl', '999', '-c', '2048', '-np', '1', '-t', '8',
  '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0', '--flash-attn', 'on', '--chat-template-file', 'jinja\cot_off.jinja', '--jinja', '--host', '127.0.0.1', '--port', "$Port")
$proc = Start-Process -FilePath 'D:\llama-prism\build\bin\llama-server.exe' -ArgumentList $srvArgs -WorkingDirectory 'D:\AI-Models' -PassThru -WindowStyle Hidden `
  -RedirectStandardOutput "$LOGS\repm_$Tag.out.log" -RedirectStandardError "$LOGS\repm_$Tag.err.log"
$ready = $false
for ($i = 0; $i -lt 120; $i++) { Start-Sleep -Seconds 1; if ($proc.HasExited) { break }; try { if ((Invoke-WebRequest -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2).StatusCode -eq 200) { $ready = $true; break } } catch {} }
if (-not $ready) { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }; Get-Content "$LOGS\repm_$Tag.err.log" -Tail 15; exit 1 }
try {
  $env:PORT = "$Port"; $env:SCALES = $Scales; $env:REPS = "$Reps"; $env:OUT = $OUT
  node (Join-Path $PSScriptRoot 'rep_multi.js') *>> "$LOGS\repm_progress_$Tag.log"
} finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}