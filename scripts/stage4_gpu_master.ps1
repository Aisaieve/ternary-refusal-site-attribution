$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
$LOGS = Join-Path $B 'results\stage4_fu\logs'
New-Item -ItemType Directory -Force -Path $LOGS | Out-Null
"MASTER START $(Get-Date -Format o)" | Out-File -Encoding utf8 (Join-Path $LOGS 'master_status.log')
Push-Location $B
& node (Join-Path $B 'scripts\stage4_gpu_phaseA_B.js') *> (Join-Path $LOGS 'phaseAB.log')
if ($LASTEXITCODE -ne 0) {
  "PHASE AB FAILED exit=$LASTEXITCODE $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 (Join-Path $LOGS 'master_status.log')
  Pop-Location
  exit $LASTEXITCODE
}
"PHASE AB DONE $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 (Join-Path $LOGS 'master_status.log')
& (Join-Path $B 'scripts\stage4_run_evals.ps1') *>> (Join-Path $LOGS 'eval_master.log')
$code = $LASTEXITCODE
Pop-Location
"MASTER EVALS EXIT=$code $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 (Join-Path $LOGS 'master_status.log')
exit $code