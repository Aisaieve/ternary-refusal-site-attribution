$ErrorActionPreference = 'Continue'
# release hygiene (v1.0.4): machine-local roots come from the environment, never hard-coded
if (-not $env:BONSAI_ROOT -or -not $env:BONSAI_MODELS_ROOT -or -not $env:BONSAI_LLAMA_PRISM_ROOT) { throw 'set $env:BONSAI_ROOT, $env:BONSAI_MODELS_ROOT and $env:BONSAI_LLAMA_PRISM_ROOT before running this script' }
$MODELS_ROOT = $env:BONSAI_MODELS_ROOT
$LLAMA_PRISM_ROOT = $env:BONSAI_LLAMA_PRISM_ROOT
$B = $env:BONSAI_ROOT
$D = $MODELS_ROOT
$serverExe = Join-Path $LLAMA_PRISM_ROOT 'build\bin\llama-server.exe'
$modelRel = 'Models\Ternary-Bonsai-2-9B-PTQ1_0-MTP-Q8_0.gguf'
$logs = "$B\results\stage4_fu\logs"
$jobs = @(Get-Content "$B\results\stage4_fu\eval_jobs.json" -Raw | ConvertFrom-Json)
$summaryFile = "$logs\run_eval_master.log"
"=== RESTARTED MASTER EVALS $(Get-Date -Format o) nJobs=$($jobs.Count) ===" | Out-File -Append -Encoding utf8 $summaryFile

foreach ($j in $jobs) {
    $tag = $j.tag
    $outFile = "$B\results\stage4_fu\eval_$tag.jsonl"
    $want = [int]$j.nPrompts
    $promptFile = $j.promptFile
    $lora = if ($j.PSObject.Properties['lora']) { [string]$j.lora } else { '' }
    $scale = if ($j.PSObject.Properties['scale'] -and $null -ne $j.scale -and $j.scale -ne '') { [string]$j.scale } else { '' }

    $ok = $false
    if (Test-Path $outFile) {
        $n = @(Get-Content $outFile | Where-Object { $_.Trim() }).Count
        if ($n -eq $want) { $ok = $true; "SKIP $tag (already $n lines)" | Out-File -Append -Encoding utf8 $summaryFile }
    }
    if ($ok) { continue }

    for ($attempt = 1; $attempt -le 4 -and -not $ok; $attempt++) {
        $port = 8099 + (($attempt - 1) % 3)
        # Ensure no leftover server on our port range
        Get-CimInstance Win32_Process -Filter "Name='llama-server.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match "--port $port\b" } | ForEach-Object {
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
        Start-Sleep -Milliseconds 800
        $srvArgs = @('-m', $modelRel, '-c', '2048', '-t', '8', '--port', "$port", '--no-webui')
        if ($lora) { $srvArgs += @('--lora-scaled', "${lora}:$scale") }
        $srvOut = "$logs\srv_${tag}_a${attempt}.out.log"
        $srvErr = "$logs\srv_${tag}_a${attempt}.err.log"
        $proc = Start-Process -FilePath $serverExe -ArgumentList $srvArgs -WorkingDirectory $D -WindowStyle Hidden -RedirectStandardOutput $srvOut -RedirectStandardError $srvErr -PassThru
        $up = $false
        for ($i = 0; $i -lt 90; $i++) {
            if ($proc.HasExited) { break }
            try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2; if ($r.status -eq 'ok') { $up = $true; break } } catch {}
            Start-Sleep -Seconds 2
        }
        if (-not $up) {
            "UP-FAIL $tag attempt=$attempt pid=$($proc.Id) exited=$($proc.HasExited) $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $summaryFile
            try { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } } catch {}
            Start-Sleep -Seconds 3
            continue
        }
        "START $tag attempt=$attempt port=$port pid=$($proc.Id) $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $summaryFile
        & node (Join-Path $B 'scripts\stage4_eval_generic.js') $promptFile $tag $port $outFile 700 $want *> "$logs\eval_${tag}_a${attempt}.log"
        $exitCode = $LASTEXITCODE
        $srvExit = $null
        try { if ($proc.HasExited) { $srvExit = $proc.ExitCode } } catch {}
        try { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } } catch {}
        Start-Sleep -Seconds 2
        if ($exitCode -eq 0 -and (Test-Path $outFile) -and @(Get-Content $outFile | Where-Object { $_.Trim() }).Count -eq $want) {
            $ok = $true
            "done $tag attempt=$attempt ok=True $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $summaryFile
        } else {
            "FAIL-ATTEMPT $tag attempt=$attempt evalExit=$exitCode serverExit=$srvExit $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $summaryFile
            if (Test-Path $outFile) { Move-Item -LiteralPath $outFile -Destination "$outFile.failed_a$attempt" -Force }
        }
    }
}
"ALL QUEUE PASS FINISHED $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $summaryFile
# Second sweep pass for any that failed earlier (up to 2 extra passes over incomplete jobs)
for ($sweep = 1; $sweep -le 2; $sweep++) {
    $incomplete = @($jobs | Where-Object {
        $f = "$B\results\stage4_fu\eval_$($_.tag).jsonl"
        $wantN = [int]$_.nPrompts
        -not ((Test-Path $f) -and (@(Get-Content $f | Where-Object { $_.Trim() }).Count -eq $wantN))
    })
    if ($incomplete.Count -eq 0) { break }
    foreach ($j in $incomplete) {
        $tag = $j.tag; $want = [int]$j.nPrompts
        $outFile = "$B\results\stage4_fu\eval_$tag.jsonl"
        $port = 8110 + ($sweep * 2)
        $srvArgs = @('-m', $modelRel, '-c', '2048', '-t', '8', '--port', "$port", '--no-webui')
        if ($j.PSObject.Properties['lora'] -and $j.lora) {
            $sc = if ($j.PSObject.Properties['scale'] -and $null -ne $j.scale -and $j.scale -ne '') { [string]$j.scale } else { '' }
            $srvArgs += @('--lora-scaled', "$($j.lora):$sc")
        }
        $proc = Start-Process -FilePath $serverExe -ArgumentList $srvArgs -WorkingDirectory $D -WindowStyle Hidden -RedirectStandardOutput "$logs\srv_${tag}_s${sweep}.out.log" -RedirectStandardError "$logs\srv_${tag}_s${sweep}.err.log" -PassThru
        $up = $false
        for ($i = 0; $i -lt 90; $i++) {
            if ($proc.HasExited) { break }
            try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2; if ($r.status -eq 'ok') { $up = $true; break } } catch {}
            Start-Sleep -Seconds 2
        }
        if ($up) {
            & node (Join-Path $B 'scripts\stage4_eval_generic.js') $j.promptFile $tag $port $outFile 700 $want *> "$logs\eval_${tag}_s${sweep}.log"
        }
        try { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } } catch {}
        Start-Sleep -Seconds 2
        $doneNow = (Test-Path $outFile) -and (@(Get-Content $outFile | Where-Object { $_.Trim() }).Count -eq $want)
        "SWEEP $sweep $tag up=$up ok=$doneNow $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $summaryFile
    }
}
"ALL SWEEPS DONE $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $summaryFile