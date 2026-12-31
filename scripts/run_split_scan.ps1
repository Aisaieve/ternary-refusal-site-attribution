# Run the site-split dose scan for the 9B model: each config is "<kind>:<scale>" (kind = attn | ssm | ffn).
# Calls serve_eval.ps1 per config, skips configs whose results/eval_<tag>.csv already exists.
#   pwsh scripts\run_split_scan.ps1 -Configs attn:2,attn:4,ssm:1.5,ffn:1.0
param(
  [string]$Configs = '',
  [int]$Reps = 1,
  [int]$MaxTok = 700
)
$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
foreach ($cfg in ($Configs -split ',' | Where-Object { $_.Trim() -ne '' })) {
  $parts = $cfg.Split(':')
  $kind = $parts[0]; $scale = [double]$parts[1]
  $stag = ('{0:0.###}' -f $scale) -replace '\.', ''
  $tag = "split_${kind}_s${stag}"
  $csv = Join-Path $B "results\eval_$tag.csv"
  if ((Test-Path $csv) -and ((Get-Item $csv).Length -gt 100)) { "SKIP $tag (exists)"; continue }
  "=== $tag scale=$scale $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 (Join-Path $B 'results\logs\split_scan.log')
  pwsh -NoProfile -File (Join-Path $PSScriptRoot 'serve_eval.ps1') -Tag $tag -Lora "Ternary-Bonsai-2-9B-Abliterated-LoRA-$kind.gguf" -Scale $scale -Reps $Reps -MaxTok $MaxTok
  "=== $tag exit=$LASTEXITCODE $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 (Join-Path $B 'results\logs\split_scan.log')
}
