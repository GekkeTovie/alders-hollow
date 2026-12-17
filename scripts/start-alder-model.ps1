<#
.SYNOPSIS
  Start Inkling-2-Mini SQ-10 via Strata op de desktop-GPU voor Alder's Hollow.

.DESCRIPTION
  Gebruikt de Strata 0.2.33 Terminal-installatie en het model op D:\AI\strata.
  Houdt 8.000 MiB VRAM vrij voor TRELLIS.2/Windows (vram-reserve-mib) en laat het
  model na 5 minuten zonder verzoeken uitladen (idle-unload). Beeldlezer en drafter
  staan uit (scheelt download, VRAM en geheugen). Het model is 10,5 GB en draait
  daarmee volledig op de GPU binnen het Alder-budget.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-alder-model.ps1
#>
param(
  [string]$DataDir = "D:\AI\strata",
  [int]$Port = 8080,
  [switch]$NoTui
)

$ErrorActionPreference = "Stop"
$strata = Join-Path $env:LOCALAPPDATA "Strata\terminal\current\bin\strata.cmd"
if (-not (Test-Path -LiteralPath $strata)) {
  throw "Strata Terminal niet gevonden op $strata. Installeer Strata 0.2.33 eerst."
}

$launchArgs = @(
  "launch",
  "--model", "sq-10",
  "--family", "inkling-2-mini",
  "--data-dir", $DataDir,
  "--context", "32k",
  "--vision", "off",
  "--drafting", "off",
  "--parallel", "1",
  "--tune", "skip",
  "--access", "local",
  "--port", "$Port",
  "--set", "vram-reserve-mib=8000",
  "--set", "idle-unload=300",
  "--save-preset", "Alder Desktop",
  "--yes"
)
if ($NoTui) { $launchArgs += "--no-tui" }

Write-Output "Start Inkling-2-Mini SQ-10 via Strata (data: $DataDir, poort: $Port)..."
& $strata @launchArgs
