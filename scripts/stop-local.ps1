<#
.SYNOPSIS
  Stop de lokaal gestarte Alder's Hollow-processen (web en server).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1 -WebOnly
  powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1 -ServerOnly
#>
[CmdletBinding()]
param(
  [switch]$ServerOnly,
  [switch]$WebOnly
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'local-common.ps1')

if ($ServerOnly -and $WebOnly) {
  throw "Gebruik niet tegelijk -ServerOnly en -WebOnly."
}

$settings = Get-HollowSettings

# Web eerst stoppen, daarna de server.
if (-not $ServerOnly) {
  $null = Stop-HollowByPidFile -PidFile $settings.WebPidFile -Pattern $script:WebProcessPattern -Label 'Web'
}
if (-not $WebOnly) {
  $null = Stop-HollowByPidFile -PidFile $settings.ServerPidFile -Pattern $script:ServerProcessPattern -Label 'Server'
}
