<#
.SYNOPSIS
  Houdt een reverse SSH-tunnel open van de desktop naar de VPS voor het Alder-model.

.DESCRIPTION
  De VPS luistert alleen op 127.0.0.1:<RemotePort> (GatewayPorts no) en stuurt dat
  door naar 127.0.0.1:<LocalPort> op deze desktop. De watchdog start ssh opnieuw
  als de verbinding wegvalt.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\desktop-tunnel.ps1
#>
param(
  [string]$SshHost = "tovie.it.com",
  [int]$LocalPort = 8080,
  [int]$RemotePort = 11435,
  [string]$LogDir = (Join-Path $env:LOCALAPPDATA "AldersHollow"),
  [switch]$Once
)

$ErrorActionPreference = "Stop"
$ssh = (Get-Command ssh.exe -ErrorAction SilentlyContinue).Source
if (-not $ssh) { $ssh = (Get-Command ssh -ErrorAction SilentlyContinue).Source }
if (-not $ssh) { throw "ssh.exe niet gevonden. Installeer OpenSSH Client." }

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$log = Join-Path $LogDir "desktop-tunnel.log"
$forward = "127.0.0.1:${RemotePort}:127.0.0.1:${LocalPort}"

function Write-Log([string]$line) {
  $stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  "$stamp $line" | Add-Content -LiteralPath $log -Encoding UTF8
}

if (-not $Once) {
  $existing = Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($forward) -and $_.CommandLine.Contains($SshHost) }
  if ($existing) {
    Write-Output "Tunnel draait al (ssh PID $($existing[0].ProcessId))."
    exit 0
  }
}

$args = @(
  "-N", "-T",
  "-o", "BatchMode=yes",
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ServerAliveInterval=30",
  "-o", "ServerAliveCountMax=3",
  "-o", "ConnectTimeout=15",
  "-R", $forward,
  $SshHost
)

Write-Log "tunnel start: lokaal $LocalPort -> VPS 127.0.0.1:$RemotePort ($SshHost)"
while ($true) {
  & $ssh @args 2>> $log
  $code = $LASTEXITCODE
  Write-Log "ssh gestopt (exit $code); opnieuw over 5 seconden"
  if ($Once) { exit $code }
  Start-Sleep -Seconds 5
}
