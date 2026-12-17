# Gedeelde helpers voor de lokale Windows-scripts van Alder's Hollow.
Set-StrictMode -Version 2.0

$script:ServerProcessPattern = 'apps[\\/]+server[\\/]+dist[\\/]+index\.js'
$script:WebProcessPattern = 'next.*start'

function Get-HollowRoot {
  return (Split-Path -Parent $PSScriptRoot)
}

function Read-HollowDotEnv {
  param([string]$Path)
  $result = @{}
  if (-not (Test-Path -LiteralPath $Path)) { return $result }
  foreach ($line in Get-Content -LiteralPath $Path) {
    $trim = $line.Trim()
    if ($trim -eq '' -or $trim.StartsWith('#')) { continue }
    $idx = $trim.IndexOf('=')
    if ($idx -lt 1) { continue }
    $key = $trim.Substring(0, $idx).Trim()
    $value = $trim.Substring($idx + 1).Trim()
    if ($value.Length -ge 2) {
      $first = $value.Substring(0, 1)
      $last = $value.Substring($value.Length - 1, 1)
      if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
        $value = $value.Substring(1, $value.Length - 2)
      }
    }
    $result[$key] = $value
  }
  return $result
}

function Convert-HollowPort {
  param([string]$Value, [int]$Fallback)
  $parsed = 0
  if ($Value -and [int]::TryParse($Value, [ref]$parsed) -and $parsed -gt 0 -and $parsed -lt 65536) {
    return $parsed
  }
  return $Fallback
}

function Get-HollowSettings {
  param([int]$ServerPortOverride = 0, [int]$WebPortOverride = 0)
  $root = Get-HollowRoot
  $envPath = Join-Path $root '.env'
  $vars = Read-HollowDotEnv -Path $envPath
  $serverPort = if ($ServerPortOverride -gt 0) { $ServerPortOverride } else { Convert-HollowPort -Value $vars['PORT'] -Fallback 8787 }
  $webPort = if ($WebPortOverride -gt 0) { $WebPortOverride } else { 3000 }
  $logDir = Join-Path $root 'logs'
  return [pscustomobject]@{
    Root = $root
    ServerPort = $serverPort
    WebPort = $webPort
    ApiUrl = "http://127.0.0.1:$serverPort"
    WebUrl = "http://127.0.0.1:$webPort"
    LogDir = $logDir
    ServerPidFile = (Join-Path $logDir 'server.pid')
    WebPidFile = (Join-Path $logDir 'web.pid')
    ServerOutLog = (Join-Path $logDir 'server.out.log')
    ServerErrLog = (Join-Path $logDir 'server.err.log')
    WebOutLog = (Join-Path $logDir 'web.out.log')
    WebErrLog = (Join-Path $logDir 'web.err.log')
  }
}

function Test-HollowProcess {
  param([int]$ProcessId, [string]$Pattern)
  $info = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
  if (-not $info) { return $false }
  if (-not $info.CommandLine) { return $false }
  return [bool]($info.CommandLine -match $Pattern)
}

function Get-LiveHollowPid {
  param([string]$PidFile, [string]$Pattern)
  if (-not (Test-Path -LiteralPath $PidFile)) { return $null }
  $raw = (Get-Content -LiteralPath $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  if (-not $raw) { return $null }
  $procId = 0
  if (-not [int]::TryParse($raw.Trim(), [ref]$procId)) { return $null }
  if (Test-HollowProcess -ProcessId $procId -Pattern $Pattern) { return $procId }
  return $null
}

function Wait-HollowHttp {
  param([string]$Url, [int]$TimeoutSec = 45)
  $previousProgress = $ProgressPreference
  $ProgressPreference = 'SilentlyContinue'
  try {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
      try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop
        if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) { return $true }
      } catch {
        Start-Sleep -Milliseconds 500
      }
    }
    return $false
  } finally {
    $ProgressPreference = $previousProgress
  }
}

function Get-HollowLogTail {
  param([string]$Path, [int]$Lines = 20)
  if (-not (Test-Path -LiteralPath $Path)) { return "(geen logbestand: $Path)" }
  $content = Get-Content -LiteralPath $Path -Tail $Lines -ErrorAction SilentlyContinue
  if (-not $content) { return "(logbestand is leeg: $Path)" }
  return ($content -join [Environment]::NewLine)
}

function Stop-HollowByPidFile {
  param([string]$PidFile, [string]$Pattern, [string]$Label)
  if (-not (Test-Path -LiteralPath $PidFile)) {
    Write-Host "$Label is niet actief (geen pidbestand)."
    return $false
  }
  $procId = Get-LiveHollowPid -PidFile $PidFile -Pattern $Pattern
  if (-not $procId) {
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
    Write-Host "$Label is niet actief (verouderd pidbestand opgeruimd)."
    return $false
  }
  try {
    Stop-Process -Id $procId -Force -ErrorAction Stop
    Wait-Process -Id $procId -Timeout 10 -ErrorAction SilentlyContinue
    Write-Host "$Label gestopt (PID $procId)."
  } catch {
    Write-Warning "$Label (PID $procId) kon niet worden gestopt: $($_.Exception.Message)"
    return $false
  } finally {
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
  }
  return $true
}
