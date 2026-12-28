[CmdletBinding()]
param(
    [ValidateSet('toggle', 'start', 'stop', 'restart', 'reset', 'status')]
    [string]$Action = 'toggle',
    [switch]$NoAdmin
)

$ErrorActionPreference = 'Stop'

$scriptsDir = $PSScriptRoot
$backendDir = Split-Path -Path $scriptsDir -Parent
$rootDir = Split-Path -Path $backendDir -Parent
$composeFile = Join-Path -Path $backendDir -ChildPath 'docker-compose.yml'
$adminDir = Join-Path -Path $rootDir -ChildPath 'frontend\admin'
$pidFile = Join-Path -Path $env:TEMP -ChildPath 'shuxiang-admin-dev.pid'
$stateFile = Join-Path -Path $env:TEMP -ChildPath 'shuxiang-admin-dev.state'
$modeFile = Join-Path -Path $env:TEMP -ChildPath 'shuxiang-admin-dev.mode'
$esbuildCacheDir = Join-Path -Path $env:LOCALAPPDATA -ChildPath 'shuxiang-tools'
$healthUrl = 'http://127.0.0.1:3000/health/ready'
$adminUrl = 'http://localhost:5173/admin/'

function Write-Step {
    param([string]$Message)
    Write-Host "[shuxiang] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "[shuxiang] $Message" -ForegroundColor Green
}

function Write-Warn-Step {
    param([string]$Message)
    Write-Host "[shuxiang] $Message" -ForegroundColor Yellow
}

function Get-ProcessStartTicks {
    param([int]$ProcessId)
    try {
        $process = Get-Process -Id $ProcessId -ErrorAction Stop
        return $process.StartTime.ToUniversalTime().Ticks
    } catch {
        return $null
    }
}

function Save-AdminProcessState {
    param([System.Diagnostics.Process]$Process)
    Set-Content -Path $pidFile -Value $Process.Id -Encoding ASCII
    $ticks = Get-ProcessStartTicks -ProcessId $Process.Id
    if ($null -ne $ticks) {
        Set-Content -Path $stateFile -Value ("{0}|{1}" -f $Process.Id, $ticks) -Encoding ASCII
    } else {
        Remove-Item -Path $stateFile -Force -ErrorAction SilentlyContinue
    }
}

function Remove-AdminProcessState {
    Remove-Item -Path $pidFile, $stateFile -Force -ErrorAction SilentlyContinue
}

function Get-VerifiedAdminProcess {
    if (-not (Test-Path -Path $pidFile) -or -not (Test-Path -Path $stateFile)) { return $null }
    try {
        $savedPid = 0
        if (-not [int]::TryParse((Get-Content -Path $pidFile -Raw).Trim(), [ref]$savedPid)) { return $null }
        $stateParts = ((Get-Content -Path $stateFile -Raw).Trim()) -split '\|'
        if ($stateParts.Count -ne 2) { return $null }
        $statePid = 0
        [long]$savedTicks = 0
        if (-not [int]::TryParse($stateParts[0], [ref]$statePid)) { return $null }
        if ($statePid -ne $savedPid) { return $null }
        if (-not [long]::TryParse($stateParts[1], [ref]$savedTicks)) { return $null }
        $proc = Get-Process -Id $savedPid -ErrorAction SilentlyContinue
        if (-not $proc -or ($proc.ProcessName -notin @('cmd', 'node', 'powershell', 'pwsh'))) { return $null }
        $ticks = Get-ProcessStartTicks -ProcessId $savedPid
        if ($null -eq $ticks -or [long]$ticks -ne $savedTicks) { return $null }
        return $proc
    } catch {
        return $null
    }
}

function Invoke-DockerQuiet {
    param([string[]]$DockerArgs)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = @(& docker @DockerArgs 2>$null)
        $code = $LASTEXITCODE
    } catch {
        $out = @()
        $code = 1
    } finally {
        $ErrorActionPreference = $prev
    }
    return @{ ExitCode = $code; Output = $out }
}

function Test-DockerDaemon {
    $res = Invoke-DockerQuiet -DockerArgs @('info')
    return ($res.ExitCode -eq 0)
}

function Resolve-DockerDesktopExe {
    $candidates = New-Object System.Collections.Generic.List[string]
    $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
    if ($dockerCmd) {
        $binDir = Split-Path -Path $dockerCmd.Source -Parent
        $resDir = Split-Path -Path $binDir -Parent
        $desktopDir = Split-Path -Path $resDir -Parent
        $candidates.Add((Join-Path -Path $desktopDir -ChildPath 'Docker Desktop.exe')) | Out-Null
    }
    if ($env:ProgramFiles) {
        $candidates.Add((Join-Path -Path $env:ProgramFiles -ChildPath 'Docker\Docker\Docker Desktop.exe')) | Out-Null
    }
    $candidates.Add('D:\Docker\Docker\Docker Desktop.exe') | Out-Null
    foreach ($c in $candidates) {
        if ($c -and (Test-Path -LiteralPath $c)) { return $c }
    }
    return ''
}

function Start-DockerDaemon {
    if (Test-DockerDaemon) { return $true }
    $exe = Resolve-DockerDesktopExe
    if (-not $exe) {
        Write-Warn-Step '未找到 Docker Desktop，请先安装 Docker Desktop for Windows。'
        return $false
    }
    Write-Step 'Docker Desktop 未运行，正在自动启动（首次启动约需 1-2 分钟，请稍候）...'
    try {
        Start-Process -FilePath $exe | Out-Null
    } catch {
        Write-Warn-Step "无法启动 Docker Desktop：$($_.Exception.Message)"
        return $false
    }
    for ($i = 1; $i -le 60; $i++) {
        Start-Sleep -Seconds 3
        if (Test-DockerDaemon) {
            Start-Sleep -Seconds 2
            return $true
        }
    }
    return $false
}

function Assert-Docker {
    $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
    if (-not $dockerCmd) {
        throw 'Docker CLI not found. Install Docker Desktop first.'
    }
    if (-not (Start-DockerDaemon)) {
        throw 'Docker 引擎尚未就绪：请手动打开 Docker Desktop，等它显示 Engine running（并确认 WSL2 正常）后重新运行本脚本。'
    }
}

function Test-ApiRunning {
    $res = Invoke-DockerQuiet -DockerArgs @('compose', '-f', $composeFile, 'ps', '-q', 'api')
    if ($res.ExitCode -ne 0 -or $res.Output.Count -eq 0) { return $false }
    $id = $res.Output[0].ToString().Trim()
    if (-not $id) { return $false }
    $stateRes = Invoke-DockerQuiet -DockerArgs @('inspect', '-f', '{{.State.Running}}', $id)
    if ($stateRes.ExitCode -ne 0 -or $stateRes.Output.Count -eq 0) { return $false }
    return ($stateRes.Output[0].ToString().Trim() -eq 'true')
}

function Wait-Health {
    param([int]$MaxAttempts = 45, [int]$DelaySeconds = 2)
    for ($i = 1; $i -le $MaxAttempts; $i++) {
        try {
            $res = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2
            if ($res.data.database -eq 'up') { return $true }
        } catch {
        }
        Start-Sleep -Seconds $DelaySeconds
    }
    return $false
}

function Test-EsbuildBinary {
    param([string]$Path)
    if (-not (Test-Path -Path $Path)) { return $false }
    & $Path --version 2>&1 | Out-Null
    return ($LASTEXITCODE -eq 0)
}

function Resolve-EsbuildBinary {
    $pattern = Join-Path -Path $adminDir -ChildPath 'node_modules\.pnpm\@esbuild+win32-x64@*\node_modules\@esbuild\win32-x64\esbuild.exe'
    $sources = @(Get-ChildItem -Path $pattern -File -ErrorAction SilentlyContinue | Sort-Object FullName -Descending)
    if ($sources.Count -eq 0) { return '' }
    $source = $sources[0].FullName
    if (Test-EsbuildBinary -Path $source) { return $source }
    if (-not (Test-Path -Path $esbuildCacheDir)) {
        New-Item -ItemType Directory -Path $esbuildCacheDir -Force | Out-Null
    }
    $cached = Join-Path -Path $esbuildCacheDir -ChildPath 'esbuild.exe'
    Copy-Item -LiteralPath $source -Destination $cached -Force -ErrorAction Stop
    if (Test-EsbuildBinary -Path $cached) {
        Write-Step "esbuild blocked in repo path; using local copy: $cached"
        return $cached
    }
    Write-Warn-Step 'esbuild.exe failed in both repo path and local cache.'
    return ''
}

function Stop-AdminDev {
    Remove-Item -Path $modeFile -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path -Path $pidFile) -and -not (Test-Path -Path $stateFile)) { return }
    $proc = Get-VerifiedAdminProcess
    if (-not $proc) {
        Write-Warn-Step 'Ignoring admin PID state that cannot be verified as a script-started process; no process was terminated.'
        Remove-AdminProcessState
        return
    }
    $savedPid = $proc.Id
    $previousErrorAction = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        taskkill /PID $savedPid /T /F 2>&1 | Out-Null
        $taskkillExit = $LASTEXITCODE
    } catch {
        $taskkillExit = 1
    } finally {
        $ErrorActionPreference = $previousErrorAction
    }
    $stillRunning = Get-Process -Id $savedPid -ErrorAction SilentlyContinue
    if ($taskkillExit -eq 0 -or -not $stillRunning) {
        Write-Step "Stopped admin server (PID $savedPid)."
        Remove-AdminProcessState
    } else {
        Write-Warn-Step "Could not stop admin server (PID $savedPid); keeping its verified state for retry."
    }
}

function Start-AdminDev {
    if ($NoAdmin) { return }
    if (-not (Test-Path -Path (Join-Path -Path $adminDir -ChildPath 'node_modules'))) {
        Write-Warn-Step 'Admin dependencies not installed; skipping admin dev. Run: cd frontend/admin; pnpm install'
        return
    }
    $previousMode = ''
    if (Test-Path -Path $modeFile) { $previousMode = (Get-Content -Path $modeFile -Raw).Trim() }
    $verifiedProcess = Get-VerifiedAdminProcess
    if ($previousMode -eq 'static' -and $verifiedProcess) {
        Stop-AdminDev
    } elseif ($verifiedProcess) {
        if (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) {
            Write-Step "Admin server already running (PID $($verifiedProcess.Id))."
            return
        }
        Write-Warn-Step 'Recorded admin process is alive but port 5173 is not listening; restarting it.'
        Stop-AdminDev
    } elseif (Test-Path -Path $pidFile -or (Test-Path -Path $stateFile)) {
        Write-Warn-Step 'Ignoring stale admin PID state that cannot be verified; no process was terminated.'
        Remove-AdminProcessState
    }
    $listening = Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue
    if ($listening) {
        Write-Warn-Step 'Port 5173 already in use; skipping admin server.'
        return
    }
    $viteJs = Join-Path -Path $adminDir -ChildPath 'node_modules\vite\bin\vite.js'
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    $logFile = Join-Path -Path $env:TEMP -ChildPath 'shuxiang-admin-dev.log'
    $errFile = Join-Path -Path $env:TEMP -ChildPath 'shuxiang-admin-dev.err.log'
    Remove-Item -Path $logFile, $errFile -Force -ErrorAction SilentlyContinue
    $arguments = $null
    if ($nodeCmd -and (Test-Path -Path $viteJs)) {
        $filePath = $nodeCmd.Source
        $arguments = "`"$viteJs`""
    } else {
        $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
        if (-not $pnpmCmd) {
            Write-Warn-Step 'Neither node+vite nor pnpm found; skipping admin dev.'
            return
        }
        $filePath = $pnpmCmd.Source
        $arguments = 'dev'
    }
    $esbuildBin = Resolve-EsbuildBinary
    if ($esbuildBin) {
        $env:ESBUILD_BINARY_PATH = $esbuildBin
    } else {
        Remove-Item Env:ESBUILD_BINARY_PATH -ErrorAction SilentlyContinue
    }
    $proc = Start-Process -FilePath $filePath -ArgumentList $arguments -WorkingDirectory $adminDir -WindowStyle Hidden -RedirectStandardOutput $logFile -RedirectStandardError $errFile -PassThru
    Save-AdminProcessState -Process $proc
    $ready = $false
    for ($i = 0; $i -lt 8; $i++) {
        Start-Sleep -Seconds 1
        if (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) { $ready = $true; break }
        if (-not (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue)) { break }
    }
    if ($ready) {
        Set-Content -Path $modeFile -Value 'dev' -Encoding ASCII
        Write-Step "Started admin dev server (PID $($proc.Id)) -> $adminUrl"
        return
    }
    if (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue) {
        Stop-AdminDev
    } else {
        Remove-AdminProcessState
    }
    $details = @()
    $details += @(Get-Content -Path $errFile -Tail 8 -ErrorAction SilentlyContinue)
    $details += @(Get-Content -Path $logFile -Tail 8 -ErrorAction SilentlyContinue)
    $staticScript = Join-Path -Path $adminDir -ChildPath 'scripts\serve-dist.mjs'
    $indexHtml = Join-Path -Path $adminDir -ChildPath 'dist\index.html'
    if ($nodeCmd -and (Test-Path -Path $staticScript) -and (Test-Path -Path $indexHtml)) {
        Write-Warn-Step 'Vite dev did not become ready; starting static fallback from dist:'
        foreach ($line in $details) { Write-Host "    $line" }
        Remove-Item -Path $logFile, $errFile -Force -ErrorAction SilentlyContinue
        $proc = Start-Process -FilePath $nodeCmd.Source -ArgumentList "`"$staticScript`"" -WorkingDirectory $adminDir -WindowStyle Hidden -RedirectStandardOutput $logFile -RedirectStandardError $errFile -PassThru
        Save-AdminProcessState -Process $proc
        $ready = $false
        for ($i = 0; $i -lt 5; $i++) {
            Start-Sleep -Seconds 1
            if (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) { $ready = $true; break }
            if (-not (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue)) { break }
        }
        if ($ready) {
            Set-Content -Path $modeFile -Value 'static' -Encoding ASCII
            Write-Step "Started admin static fallback (PID $($proc.Id)) -> $adminUrl"
        } else {
            if (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue) {
                Stop-AdminDev
            } else {
                Remove-AdminProcessState
            }
            Write-Warn-Step 'Static fallback also failed; see logs:'
            $fallbackDetails = @()
            $fallbackDetails += @(Get-Content -Path $errFile -Tail 8 -ErrorAction SilentlyContinue)
            $fallbackDetails += @(Get-Content -Path $logFile -Tail 8 -ErrorAction SilentlyContinue)
            foreach ($line in $fallbackDetails) { Write-Host "    $line" }
        }
        return
    }
    Write-Warn-Step 'Admin dev server did not become ready. Details:'
    foreach ($line in $details) { Write-Host "    $line" }
    Write-Warn-Step 'Try manually: cd frontend/admin; pnpm dev'
}

function Invoke-Compose {
    param([string[]]$Arguments)
    Push-Location -Path $backendDir
    try {
        & docker compose -f $composeFile @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "docker compose $($Arguments -join ' ') failed (exit $LASTEXITCODE)."
        }
    } finally {
        Pop-Location
    }
}

function Start-Backend {
    Assert-Docker
    Write-Step 'Starting backend (db + migrations + seed + API)...'
    Invoke-Compose -Arguments @('up', '--build', '-d')
    Write-Step 'Waiting for health check...'
    if (-not (Wait-Health)) {
        $message = 'Health check timed out. Inspect logs: docker compose -f backend/docker-compose.yml logs -f api'
        Write-Warn-Step $message
        throw $message
    }
    Write-Ok 'Backend ready at http://localhost:3000/health/ready'
    Start-AdminDev
    Write-Ok 'Done. Open miniprogram in WeChat DevTools (API base: http://127.0.0.1:3000/api/v1)'
}

function Stop-Backend {
    if (-not $NoAdmin) {
        Stop-AdminDev
    }
    if (-not (Test-DockerDaemon)) {
        Write-Warn-Step 'Docker engine is not running; backend containers are already stopped (Docker Desktop was not started).'
        return
    }
    Write-Step 'Stopping backend containers (data volumes kept)...'
    Invoke-Compose -Arguments @('down')
    Write-Ok 'Stopped. Run again to start.'
}

switch ($Action) {
    'start' {
        Start-Backend
    }
    'stop' {
        Stop-Backend
    }
    'toggle' {
        Assert-Docker
        $apiUp = Test-ApiRunning
        if ($NoAdmin) {
            if ($apiUp) { Stop-Backend } else { Start-Backend }
            return
        }
        $adminUp = @(Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue).Count -gt 0
        if ($apiUp -and -not $adminUp) {
            Write-Step 'Backend is up but admin server is down; starting admin server only...'
            Start-AdminDev
            return
        }
        if ($apiUp) { Stop-Backend } else { Start-Backend }
    }
    'restart' {
        Assert-Docker
        if (-not $NoAdmin) {
            Stop-AdminDev
        }
        Invoke-Compose -Arguments @('down')
        Start-Backend
    }
    'reset' {
        Assert-Docker
        Write-Step 'Restarting api container to re-run seed...'
        Invoke-Compose -Arguments @('restart', 'api')
        if (-not (Wait-Health)) {
            $message = 'Health check timed out after reset. Inspect logs: docker compose -f backend/docker-compose.yml logs -f api'
            Write-Warn-Step $message
            throw $message
        }
        Write-Ok 'Demo data reset and backend ready.'
    }
    'status' {
        if (Test-DockerDaemon) {
            Invoke-Compose -Arguments @('ps')
            if (Wait-Health -MaxAttempts 1 -DelaySeconds 1) {
                Write-Ok 'Backend healthy.'
            } else {
                Write-Warn-Step 'Backend not healthy.'
            }
        } else {
            Write-Warn-Step 'Docker engine is not running; backend containers are unavailable (Docker Desktop was not started).'
        }
        $adminUp = @(Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue).Count -gt 0
        if ($adminUp) {
            Write-Ok "Admin server listening on $adminUrl"
        } else {
            Write-Warn-Step 'Admin server is NOT running on port 5173.'
        }
    }
}
