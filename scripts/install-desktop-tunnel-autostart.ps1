<#
.SYNOPSIS
  Zet de Alder-tunnel-watchdog in de Windows-opstartmap van de huidige gebruiker.

.DESCRIPTION
  Maakt een verborgen VBS-launcher in de Startup-map die scripts\desktop-tunnel.ps1
  bij elke aanmelding start. Geen administratorrechten nodig.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-desktop-tunnel-autostart.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-desktop-tunnel-autostart.ps1 -Remove
#>
param(
  [string]$TunnelScript = (Join-Path $PSScriptRoot "desktop-tunnel.ps1"),
  [string]$LogDir = (Join-Path $env:LOCALAPPDATA "AldersHollow"),
  [switch]$Remove
)

$ErrorActionPreference = "Stop"
$startup = [Environment]::GetFolderPath("Startup")
$launcher = Join-Path $startup "AldersHollowTunnel.vbs"

if ($Remove) {
  if (Test-Path -LiteralPath $launcher) {
    Remove-Item -LiteralPath $launcher -Force
    Write-Output "Opstartlauncher verwijderd: $launcher"
  } else {
    Write-Output "Geen opstartlauncher gevonden."
  }
  exit 0
}

if (-not (Test-Path -LiteralPath $TunnelScript)) { throw "Tunnel-script niet gevonden: $TunnelScript" }
$TunnelScript = (Resolve-Path -LiteralPath $TunnelScript).Path
$LogDir = $LogDir.TrimEnd('\')
$vbs = @"
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$TunnelScript""", 0, False
"@
Set-Content -LiteralPath $launcher -Value $vbs -Encoding ASCII
Write-Output "Opstartlauncher gemaakt: $launcher"
Write-Output "De tunnel start vanaf de volgende aanmelding automatisch (watchdog in scripts\desktop-tunnel.ps1)."
