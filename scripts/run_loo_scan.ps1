# Leave-one-out scan at constant total budget: for a kind (attn|ssm) remove one layer at a time,
# rescale the rest so that n_sites*scale == Budget (same total adapter strength as the full sweep point),
# then evaluate. Predicts per-layer causal contribution beyond mere budget loss.
#   pwsh scripts\run_loo_scan.ps1 -Kind attn -Budget 64
#   pwsh scripts\run_loo_scan.ps1 -Kind ssm  -Budget 60
param(
  [Parameter(Mandatory=$true)][string]$Kind,
  [Parameter(Mandatory=$true)][double]$Budget,
  [int]$Reps = 1,
  [int]$MaxTok = 700
)
$ErrorActionPreference = 'Stop'
$B = Split-Path -Parent $PSScriptRoot
$siteCsv = Join-Path $B "results\lora_sites_${Kind}_global.csv"
$layers = [int[]](Get-Content $siteCsv | Select-Object -Skip 1 | Where-Object { $_.Trim() } | ForEach-Object { if ($_ -match '^blk\.(\d+)\.') { $Matches[1] } })
$n = $layers.Count
$scale = [math]::Round($Budget / ($n - 1), 3)
"loo ${Kind}: $n sites, budget=$Budget -> loo scale=$scale"
# release hygiene (v1.0.4): machine-local roots come from the environment, never hard-coded
if (-not $env:BONSAI_MODELS_ROOT) { throw 'set $env:BONSAI_MODELS_ROOT before running this script' }
$MODELS_ROOT = $env:BONSAI_MODELS_ROOT
$env:BONSAI_GGUF = Join-Path $MODELS_ROOT 'Models\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf'
$env:BONSAI_GLOBAL = '1'; $env:BONSAI_SCHEDULE = 'uniform'; $env:BONSAI_C = '1.0'; $env:BONSAI_ONLY = "$Kind"
$env:BONSAI_RECOMMENDED_SCALE = ''
foreach ($l in $layers) {
  $tag = "loo_${Kind}_x${l}"
  $csv = Join-Path $B "results\eval_$tag.csv"
  if ((Test-Path $csv) -and ((Get-Item $csv).Length -gt 100)) { "SKIP $tag"; continue }
  $loraName = "loo\9b_${Kind}_minus_$l.gguf"
  $env:BONSAI_SKIP_LAYERS = "$l"
  $env:BONSAI_LORA_OUT = Join-Path (Join-Path $MODELS_ROOT 'LoRA') $loraName
  $env:BONSAI_STATS_NAME = "loo_${Kind}_minus_$l"
  node (Join-Path $PSScriptRoot 'make_lora.js') | Select-Object -Last 2
  pwsh -NoProfile -File (Join-Path $PSScriptRoot 'serve_eval.ps1') -Tag $tag -Lora $loraName -Scale $scale -Reps $Reps -MaxTok $MaxTok
}
Remove-Item Env:BONSAI_SKIP_LAYERS -ErrorAction SilentlyContinue
"loo $Kind done"
