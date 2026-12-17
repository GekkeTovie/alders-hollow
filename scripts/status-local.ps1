<#
.SYNOPSIS
  Toon de status van de lokaal gestarte Alder's Hollow-server en -webapp.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\status-local.ps1
#>
[CmdletBinding()]
param(
  [int]$ServerPort = 0,
  [int]$WebPort = 0
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'local-common.ps1')

$settings = Get-HollowSettings -ServerPortOverride $ServerPort -WebPortOverride $WebPort
$serverPid = Get-LiveHollowPid -PidFile $settings.ServerPidFile -Pattern $script:ServerProcessPattern
$webPid = Get-LiveHollowPid -PidFile $settings.WebPidFile -Pattern $script:WebProcessPattern

$serverHealth = $false
$webHealth = $false
if ($serverPid) { $serverHealth = Wait-HollowHttp -Url "$($settings.ApiUrl)/api/v1/health" -TimeoutSec 2 }
if ($webPid) { $webHealth = Wait-HollowHttp -Url "$($settings.WebUrl)/" -TimeoutSec 2 }

$serverState = if ($serverPid -and $serverHealth) { 'draait (health ok)' } elseif ($serverPid) { 'proces actief, health mislukt' } else { 'gestopt' }
$webState = if ($webPid -and $webHealth) { 'draait (health ok)' } elseif ($webPid) { 'proces actief, health mislukt' } else { 'gestopt' }

Write-Host "Alder's Hollow - lokale status"
Write-Host ("  Server : {0} | PID {1} | {2}/api/v1/health" -f $serverState, $(if ($serverPid) { $serverPid } else { '-' }), $settings.ApiUrl)
Write-Host ("  Web    : {0} | PID {1} | {2}/" -f $webState, $(if ($webPid) { $webPid } else { '-' }), $settings.WebUrl)
Write-Host ("  Logs   : {0}" -f $settings.LogDir)

if ($serverPid -and $serverHealth -and $webPid -and $webHealth) { exit 0 }
exit 1
