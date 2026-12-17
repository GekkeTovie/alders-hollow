<#
.SYNOPSIS
  Start Alder's Hollow lokaal op Windows: server (Fastify, standaard poort 8787) en web (Next.js, 3000).

.DESCRIPTION
  Start beide processen verborgen op de achtergrond, schrijft logs naar logs\ en PID-bestanden naar logs\.
  Bouwt eerst als dist-bestanden ontbreken. Gebruik scripts\stop-local.ps1 om te stoppen en
  scripts\status-local.ps1 voor status.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1 -SkipBuild
  # -ServerPort en -WebPort zijn voor geïsoleerde tests; de web-API-proxy is build-time op 8787 gericht.
#>
[CmdletBinding()]
param(
  [int]$ServerPort = 0,
  [int]$WebPort = 0,
  [switch]$SkipBuild,
  [int]$TimeoutSec = 45
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'local-common.ps1')

$settings = Get-HollowSettings -ServerPortOverride $ServerPort -WebPortOverride $WebPort
$root = $settings.Root
Set-Location -LiteralPath $root

$envPath = Join-Path $root '.env'
if (-not (Test-Path -LiteralPath $envPath)) {
  if (-not (Test-Path -LiteralPath (Join-Path $root '.env.example'))) {
    throw "Geen .env en geen .env.example gevonden in $root."
  }
  Copy-Item -LiteralPath (Join-Path $root '.env.example') -Destination $envPath
  Write-Host "Geen .env gevonden; .env.example gekopieerd naar .env. Pas eventueel LLM-instellingen aan."
}
New-Item -ItemType Directory -Force -Path $settings.LogDir | Out-Null

$sharedBuilt = Test-Path -LiteralPath (Join-Path $root 'packages/shared/dist/index.js')
$serverBuilt = Test-Path -LiteralPath (Join-Path $root 'apps/server/dist/index.js')
$webBuilt = Test-Path -LiteralPath (Join-Path $root 'apps/web/.next/BUILD_ID')
$needBuild = -not ($sharedBuilt -and $serverBuilt -and $webBuilt)

if ($SkipBuild -and $needBuild) {
  throw "Build ontbreekt (shared/server/web). Draai 'pnpm -r build' of start zonder -SkipBuild."
}
if (-not $SkipBuild -and $needBuild) {
  $pnpmCommand = Get-Command pnpm -ErrorAction SilentlyContinue
  if (-not $pnpmCommand) {
    throw "pnpm niet gevonden. Installeer Node 22+ en pnpm 10: npm install -g pnpm@10"
  }
  Write-Host "Build ontbreekt; shared, server en web worden gebouwd (pnpm -r build)..."
  & $pnpmCommand.Source -r build
  if ($LASTEXITCODE -ne 0) { throw "Build mislukt (exit $LASTEXITCODE)." }
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) { throw "Node.js niet gevonden. Installeer Node 22 of hoger." }
$nodeExe = $nodeCommand.Source

# --- Server ---
$serverPid = Get-LiveHollowPid -PidFile $settings.ServerPidFile -Pattern $script:ServerProcessPattern
if ($serverPid) {
  Write-Host "Server draait al (PID $serverPid): $($settings.ApiUrl)"
} else {
  $busy = Get-NetTCPConnection -LocalPort $settings.ServerPort -State Listen -ErrorAction SilentlyContinue
  if ($busy) {
    throw "Poort $($settings.ServerPort) is al in gebruik. Stop het andere proces of kies een andere -ServerPort."
  }
  Remove-Item -LiteralPath $settings.ServerPidFile -Force -ErrorAction SilentlyContinue
  foreach ($log in @($settings.ServerOutLog, $settings.ServerErrLog)) {
    if (Test-Path -LiteralPath $log) { Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue }
  }
  $launcher = Join-Path $PSScriptRoot 'local-launch.mjs'
  if (-not (Test-Path -LiteralPath $launcher)) { throw "Launcher ontbreekt: $launcher" }
  $oldPort = $env:PORT
  $oldHost = $env:HOST
  try {
    $env:PORT = [string]$settings.ServerPort
    $env:HOST = '127.0.0.1'
    & $nodeExe $launcher --cwd $root --out $settings.ServerOutLog --err $settings.ServerErrLog --pid $settings.ServerPidFile --cmd $nodeExe 'apps/server/dist/index.js'
    $launchExit = $LASTEXITCODE
  } finally {
    $env:PORT = $oldPort
    $env:HOST = $oldHost
  }
  if ($launchExit -ne 0) { throw "Server kon niet worden gestart (launcher exit $launchExit)." }
  $startedPid = 0
  $null = [int]::TryParse((Get-Content -LiteralPath $settings.ServerPidFile -ErrorAction SilentlyContinue | Select-Object -First 1), [ref]$startedPid)
  $healthy = Wait-HollowHttp -Url "$($settings.ApiUrl)/api/v1/health" -TimeoutSec $TimeoutSec
  if (-not $healthy) {
    if ($startedPid -gt 0) { Stop-Process -Id $startedPid -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $settings.ServerPidFile -Force -ErrorAction SilentlyContinue
    $tail = Get-HollowLogTail -Path $settings.ServerErrLog
    throw "Server startte niet binnen $TimeoutSec seconden. Laatste fouten:`n$tail"
  }
  Write-Host "Server gestart (PID $startedPid): $($settings.ApiUrl)"
}

# --- Web ---
$webPid = Get-LiveHollowPid -PidFile $settings.WebPidFile -Pattern $script:WebProcessPattern
if ($webPid) {
  Write-Host "Web draait al (PID $webPid): $($settings.WebUrl)"
} else {
  $busy = Get-NetTCPConnection -LocalPort $settings.WebPort -State Listen -ErrorAction SilentlyContinue
  if ($busy) {
    throw "Poort $($settings.WebPort) is al in gebruik. Stop het andere proces of kies een andere -WebPort."
  }
  $webDir = Join-Path $root 'apps/web'
  $nextBin = Join-Path $webDir 'node_modules/next/dist/bin/next'
  if (-not (Test-Path -LiteralPath $nextBin)) {
    throw "Next.js niet gevonden in apps/web/node_modules. Draai eerst 'pnpm install'."
  }
  Remove-Item -LiteralPath $settings.WebPidFile -Force -ErrorAction SilentlyContinue
  foreach ($log in @($settings.WebOutLog, $settings.WebErrLog)) {
    if (Test-Path -LiteralPath $log) { Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue }
  }
  $launcher = Join-Path $PSScriptRoot 'local-launch.mjs'
  if (-not (Test-Path -LiteralPath $launcher)) { throw "Launcher ontbreekt: $launcher" }
  $oldProxyTarget = $env:API_PROXY_TARGET
  $oldNodeEnv = $env:NODE_ENV
  try {
    $env:API_PROXY_TARGET = "http://127.0.0.1:$($settings.ServerPort)"
    $env:NODE_ENV = 'production'
    & $nodeExe $launcher --cwd $webDir --out $settings.WebOutLog --err $settings.WebErrLog --pid $settings.WebPidFile --cmd $nodeExe $nextBin 'start' '-H' '127.0.0.1' '-p' ([string]$settings.WebPort)
    $launchExit = $LASTEXITCODE
  } finally {
    $env:API_PROXY_TARGET = $oldProxyTarget
    $env:NODE_ENV = $oldNodeEnv
  }
  if ($launchExit -ne 0) { throw "Web kon niet worden gestart (launcher exit $launchExit)." }
  $startedPid = 0
  $null = [int]::TryParse((Get-Content -LiteralPath $settings.WebPidFile -ErrorAction SilentlyContinue | Select-Object -First 1), [ref]$startedPid)
  $healthy = Wait-HollowHttp -Url "$($settings.WebUrl)/" -TimeoutSec $TimeoutSec
  if (-not $healthy) {
    if ($startedPid -gt 0) { Stop-Process -Id $startedPid -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $settings.WebPidFile -Force -ErrorAction SilentlyContinue
    $tail = Get-HollowLogTail -Path $settings.WebErrLog
    throw "Web startte niet binnen $TimeoutSec seconden. Laatste fouten:`n$tail"
  }
  Write-Host "Web gestart (PID $startedPid): $($settings.WebUrl)"
}

Write-Host ""
Write-Host "Alder's Hollow draait."
Write-Host "  Web:      $($settings.WebUrl)"
Write-Host "  API:      $($settings.ApiUrl)/api/v1/now"
Write-Host "  Health:   $($settings.ApiUrl)/api/v1/health"
Write-Host "  Logs:     $($settings.LogDir)"
Write-Host "Stoppen:   powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1"
Write-Host "Status:    powershell -ExecutionPolicy Bypass -File .\scripts\status-local.ps1"
