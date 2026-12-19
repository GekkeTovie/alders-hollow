<#
.SYNOPSIS
  Start Inkling-2-Mini (llama.cpp, GGUF IQ2_XXS) op de desktop-GPU voor Alder's Hollow.

.DESCRIPTION
  Start llama-server (mainline llama.cpp build b13369, ROCm/HIP) op
  127.0.0.1:8081 met alias inkling-2-mini-sq-10 en prioriteit BelowNormal.
  Daarvoor zet het de throttle-proxy (alder_throttle_proxy.py, 50% duty) op
  127.0.0.1:8080; de reverse SSH-tunnel stuurt VPS 127.0.0.1:11435 door naar
  deze poort 8080. /health en /v1/models gaan direct door de proxy heen.
  De chat-template opent het antwoordblok direct (denken uit) en de logit-bias
  blokkeert de denk-token en nieuwe-regel-tokens, zodat het model compacte JSON
  binnen het tokenbudget geeft.

  -InstallAutostart zet een verborgen launcher in de Startup-map.
  -RemoveAutostart haalt die launcher weg.
  -Stop stopt de draaiende llama-server (poort 8081) en throttle-proxy (poort 8080).

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-alder-model.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-alder-model.ps1 -InstallAutostart
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-alder-model.ps1 -Stop
#>
param(
  [string]$EngineDir = "D:\inkling-llama\engine\llama-b13369",
  [string]$Model = "D:\inkling-llama\models\Inkling-2-Mini-UD-IQ2_XXS.gguf",
  [string]$Template = "D:\inkling-llama\templates\inkling-json.jinja",
  [string]$LogDir = "D:\inkling-llama\logs",
  [string]$RocmBin = "C:\Users\TovieIT\.lmstudio\extensions\backends\vendor\win-llama-rocm-vendor-v6\bin",
  [string]$Alias = "inkling-2-mini-sq-10",
  [int]$Port = 8080,
  [int]$UpstreamPort = 8081,
  [double]$Duty = 0.5,
  [string]$Priority = "BelowNormal",
  [string]$ThrottleProxy = "D:\inkling-llama\tools\alder_throttle_proxy.py",
  [string]$ProxyPython = "D:\trellis2\venv\Scripts\python.exe",
  [int]$ContextSize = 8192,
  [int]$Threads = 8,
  [int]$StartupTimeoutSec = 300,
  [switch]$Stop,
  [switch]$InstallAutostart,
  [switch]$RemoveAutostart
)

$ErrorActionPreference = "Stop"
$startup = [Environment]::GetFolderPath("Startup")
$launcher = Join-Path $startup "AldersHollowModel.vbs"

if ($RemoveAutostart) {
  if (Test-Path -LiteralPath $launcher) {
    Remove-Item -LiteralPath $launcher -Force
    Write-Output "Opstartlauncher verwijderd: $launcher"
  } else {
    Write-Output "Geen opstartlauncher gevonden."
  }
  exit 0
}

if ($InstallAutostart) {
  $scriptPath = (Resolve-Path -LiteralPath $PSCommandPath).Path
  $vbs = @"
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$scriptPath""", 0, False
"@
  Set-Content -LiteralPath $launcher -Value $vbs -Encoding ASCII
  Write-Output "Opstartlauncher gemaakt: $launcher"
  Write-Output "Het model start vanaf de volgende aanmelding automatisch via scripts\start-alder-model.ps1."
  exit 0
}

function Get-PortListener {
  param([int]$LocalPort)
  try {
    return (Get-NetTCPConnection -LocalPort $LocalPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1)
  } catch {
    return $null
  }
}

function Test-Health {
  param([int]$LocalPort)
  try {
    $h = Invoke-RestMethod -Uri "http://127.0.0.1:$LocalPort/health" -TimeoutSec 2
    return ($h.status -eq "ok")
  } catch {
    return $false
  }
}

if ($Stop) {
  $any = $false
  $llamaConn = Get-PortListener -LocalPort $UpstreamPort
  if ($llamaConn) {
    $proc = Get-Process -Id $llamaConn.OwningProcess -ErrorAction SilentlyContinue
    if ($proc -and $proc.ProcessName -eq "llama-server") {
      Stop-Process -Id $proc.Id -Force
      Write-Output "llama-server gestopt (PID $($proc.Id), poort $UpstreamPort)."
      $any = $true
    } else {
      $pname = if ($proc) { $proc.ProcessName } else { "?" }
      Write-Output "Poort $UpstreamPort is in gebruik door $pname (PID $($llamaConn.OwningProcess)); niet gestopt."
    }
  }
  $pubConn = Get-PortListener -LocalPort $Port
  if ($pubConn) {
    $pinfo = Get-CimInstance Win32_Process -Filter "ProcessId=$($pubConn.OwningProcess)" -ErrorAction SilentlyContinue
    $pname = if ($pinfo) { $pinfo.Name } else { "?" }
    $pcmd = if ($pinfo -and $pinfo.CommandLine) { $pinfo.CommandLine } else { "" }
    if ($pcmd -match "alder_throttle_proxy\.py") {
      Stop-Process -Id $pubConn.OwningProcess -Force -ErrorAction SilentlyContinue
      Write-Output "throttle-proxy gestopt (PID $($pubConn.OwningProcess), poort $Port)."
      $any = $true
    } elseif ($pname -eq "llama-server.exe") {
      Stop-Process -Id $pubConn.OwningProcess -Force -ErrorAction SilentlyContinue
      Write-Output "llama-server gestopt (PID $($pubConn.OwningProcess), oude poort $Port)."
      $any = $true
    } else {
      Write-Output "Poort $Port is in gebruik door $pname (PID $($pubConn.OwningProcess)); niet gestopt."
    }
  }
  if (-not $any) {
    Write-Output "Geen llama-server of throttle-proxy actief op poort $Port/$UpstreamPort."
  }
  exit 0
}

$exe = Join-Path $EngineDir "llama-server.exe"
foreach ($path in @($exe, $Model, $Template, $RocmBin, $ThrottleProxy, $ProxyPython)) {
  if (-not (Test-Path -LiteralPath $path)) { throw "Niet gevonden: $path" }
}
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# 1) llama-server op de interne poort (achter de throttle-proxy).
$llamaConn = Get-PortListener -LocalPort $UpstreamPort
if ($llamaConn) {
  if (-not (Test-Health $UpstreamPort)) {
    throw "Poort $UpstreamPort is al in gebruik door PID $($llamaConn.OwningProcess) en /health is niet ok."
  }
  $lp = Get-Process -Id $llamaConn.OwningProcess -ErrorAction SilentlyContinue
  $lname = if ($lp) { $lp.ProcessName } else { "?" }
  if ($lname -ne "llama-server") {
    throw "Poort $UpstreamPort is bezet door $lname (PID $($llamaConn.OwningProcess)), niet door llama-server."
  }
  try { $lp.PriorityClass = $Priority } catch { Write-Output "Waarschuwing: prioriteit $Priority zetten mislukt: $($_.Exception.Message)" }
  Write-Output "llama-server draait al op poort $UpstreamPort (PID $($lp.Id), prioriteit $($lp.PriorityClass))."
} else {
  $env:PATH = "$RocmBin;$env:PATH"
  $outLog = Join-Path $LogDir "llama-server-alder.out.log"
  $errLog = Join-Path $LogDir "llama-server-alder.err.log"

  # Denk-token (200008) plus alle tokens met een nieuwe regel (compacte JSON op 1 regel).
  $biasIds = @(
    200008, 198, 68014, 68017, 68019, 68247, 70392, 77928, 90346, 117762, 118472,
    125285, 142647, 149865, 149867, 149868, 149871, 149872, 149874, 149875, 150148,
    150213, 150835, 152441, 160988, 197045
  )
  $argList = @(
    "-m", $Model, "--alias", $Alias, "--host", "127.0.0.1", "--port", "$UpstreamPort",
    "-ngl", "99", "-fa", "on", "-c", "$ContextSize", "-np", "1", "-t", "$Threads",
    "--chat-template-file", $Template
  )
  foreach ($id in $biasIds) { $argList += "--logit-bias"; $argList += "$id-100" }

  $proc = Start-Process -FilePath $exe -ArgumentList $argList -WorkingDirectory $EngineDir -WindowStyle Hidden `
    -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
  try { $proc.PriorityClass = $Priority } catch { Write-Output "Waarschuwing: prioriteit $Priority zetten mislukt: $($_.Exception.Message)" }
  Write-Output "llama-server gestart (PID $($proc.Id), poort $UpstreamPort, prioriteit $($proc.PriorityClass)); wacht tot het model geladen is..."

  $ready = $false
  $deadline = (Get-Date).AddSeconds($StartupTimeoutSec)
  while ((Get-Date) -lt $deadline) {
    if ($proc.HasExited) {
      throw "llama-server stopte met code $($proc.ExitCode). Zie $errLog"
    }
    if (Test-Health $UpstreamPort) {
      $ready = $true
      break
    }
    Start-Sleep -Milliseconds 1500
  }
  if (-not $ready) {
    throw "Model niet klaar binnen $StartupTimeoutSec seconden. Zie $errLog"
  }
  Write-Output "Model klaar op http://127.0.0.1:$UpstreamPort (alias $Alias, PID $($proc.Id))."
}

# 2) throttle-proxy op de publieke poort (tunnel-doel).
$pubConn = Get-PortListener -LocalPort $Port
if ($pubConn) {
  $pinfo = Get-CimInstance Win32_Process -Filter "ProcessId=$($pubConn.OwningProcess)" -ErrorAction SilentlyContinue
  $pcmd = if ($pinfo -and $pinfo.CommandLine) { $pinfo.CommandLine } else { "" }
  $pname = if ($pinfo) { $pinfo.Name } else { "?" }
  if ($pcmd -match "alder_throttle_proxy\.py") {
    if (Test-Health $Port) {
      Write-Output "Throttle-proxy draait al op poort $Port (PID $($pubConn.OwningProcess), duty $Duty -> poort $UpstreamPort)."
      exit 0
    }
    Stop-Process -Id $pubConn.OwningProcess -Force -ErrorAction SilentlyContinue
    for ($i = 0; $i -lt 20; $i++) {
      if (-not (Get-PortListener -LocalPort $Port)) { break }
      Start-Sleep -Milliseconds 250
    }
  } else {
    throw "Poort $Port is in gebruik door $pname (PID $($pubConn.OwningProcess)); geen throttle-proxy."
  }
}

$proxyOut = Join-Path $LogDir "throttle-proxy.out.log"
$proxyErr = Join-Path $LogDir "throttle-proxy.log"
$proxyArgs = @($ThrottleProxy, "--port", "$Port", "--upstream", "http://127.0.0.1:$UpstreamPort", "--duty", "$Duty")
$pproc = Start-Process -FilePath $ProxyPython -ArgumentList $proxyArgs -WorkingDirectory (Split-Path -Parent $ThrottleProxy) `
  -WindowStyle Hidden -RedirectStandardOutput $proxyOut -RedirectStandardError $proxyErr -PassThru
$ready = $false
$deadline = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $deadline) {
  if ($pproc.HasExited) {
    throw "throttle-proxy stopte met code $($pproc.ExitCode). Zie $proxyErr"
  }
  if (Test-Health $Port) {
    $ready = $true
    break
  }
  Start-Sleep -Milliseconds 300
}
if (-not $ready) {
  throw "Throttle-proxy antwoordt niet op poort $Port. Zie $proxyErr"
}
Write-Output "Throttle-proxy gestart op http://127.0.0.1:$Port -> http://127.0.0.1:$UpstreamPort (duty $Duty, PID $($pproc.Id))."
