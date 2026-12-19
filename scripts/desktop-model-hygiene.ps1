<#
.SYNOPSIS
  Houdt de modellen voor Alder's Hollow op D: en verwijdert oude modelbestanden bij een wissel.

.DESCRIPTION
  Standaard alleen rapport (dry-run). Met -Apply worden oude Alder-modelbestanden
  verwijderd die niet meer nodig zijn:
    - D:\AI\strata\models\qwen4-35b-a3b (geteste maar afgewezen Qwen4-35B-A3B Compact + PLE Q4 + tussenbestanden)
    - D:\AI\qwen4-35b-a3b\models (oude llama.cpp UD-IQ4_XS + mmproj)
    - D:\AI\qwen4-35b-a3b\strata\packs, models en engine* (oude eigen Strata-proef)
  Het actieve model staat nu in D:\inkling-llama (llama.cpp, GGUF) en blijft staan;
  dit script is alleen nog voor oude Qwen4/Strata-resten.
  Grote modelbestanden horen niet op C:; het script waarschuwt als er zulke bestanden
  in de Strata-installatie op C: staan.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\desktop-model-hygiene.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\desktop-model-hygiene.ps1 -Apply
#>
param(
  [string]$ModelRoot = "D:\AI\strata",
  [string]$LegacyRoot = "D:\AI\qwen4-35b-a3b",
  [string[]]$StaleModelDirs = @("D:\AI\strata\models\qwen4-35b-a3b"),
  [switch]$Apply
)

$ErrorActionPreference = "Stop"

function Get-DirSize([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return 0L }
  $sum = 0L
  Get-ChildItem -LiteralPath $path -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { $sum += $_.Length }
  return $sum
}
function Format-Gb([long]$bytes) { "{0:N2} GB" -f ($bytes / 1GB) }

$driveC = Get-PSDrive -Name C -ErrorAction SilentlyContinue
$driveD = Get-PSDrive -Name D -ErrorAction SilentlyContinue
Write-Output "Schijfruimte: C vrij $(if ($driveC) { Format-Gb $driveC.Free } else { 'onbekend' }); D vrij $(if ($driveD) { Format-Gb $driveD.Free } else { 'onbekend' })"

Write-Output "Modellen (D:): $ModelRoot\models"
$staleFull = @()
foreach ($stale in $StaleModelDirs) {
  if ($stale -and (Test-Path -LiteralPath $stale)) { $staleFull += (Resolve-Path -LiteralPath $stale).Path }
}
$activeModels = Get-ChildItem -LiteralPath (Join-Path $ModelRoot "models") -Directory -ErrorAction SilentlyContinue
foreach ($modelDir in $activeModels) {
  $size = Get-DirSize $modelDir.FullName
  if ($staleFull -contains $modelDir.FullName) {
    Write-Output ("  oud (verwijderbaar): {0,8}  {1}" -f (Format-Gb $size), $modelDir.FullName)
  } else {
    Write-Output ("  actief:              {0,8}  {1}" -f (Format-Gb $size), $modelDir.FullName)
    Get-ChildItem -LiteralPath $modelDir.FullName -Recurse -File -ErrorAction SilentlyContinue |
      Where-Object { $_.Length -gt 100MB -and $_.Name -notlike '*.part' } |
      Sort-Object Length -Descending |
      Select-Object -First 8 |
      ForEach-Object { Write-Output ("      {0,8}  {1}" -f (Format-Gb $_.Length), $_.Name) }
  }
}

$legacyTargets = @(
  (Join-Path $LegacyRoot "models"),
  (Join-Path $LegacyRoot "strata\packs"),
  (Join-Path $LegacyRoot "strata\models"),
  (Join-Path $LegacyRoot "strata\engine"),
  (Join-Path $LegacyRoot "strata\engine-0.1.74")
)
$removeList = @()
foreach ($stale in $staleFull) {
  $size = Get-DirSize $stale
  if ($size -gt 100MB) { $removeList += [pscustomobject]@{ Path = $stale; Bytes = $size; Kind = "oud Strata-model" } }
}
foreach ($target in $legacyTargets) {
  if (Test-Path -LiteralPath $target) {
    $size = Get-DirSize $target
    if ($size -gt 100MB) { $removeList += [pscustomobject]@{ Path = $target; Bytes = $size; Kind = "oude llama.cpp/Strata-proef" } }
  }
}
$legacyBytes = 0L
foreach ($item in $removeList) {
  $legacyBytes += $item.Bytes
  Write-Output ("  {0}: {1,8}  {2}" -f $item.Kind, (Format-Gb $item.Bytes), $item.Path)
}

# Grote gewichten horen niet op C:. Alleen de Strata-programma's staan daar.
$strataInstall = Join-Path $env:LOCALAPPDATA "Strata\install"
if (Test-Path -LiteralPath $strataInstall) {
  $bigOnC = Get-ChildItem -LiteralPath $strataInstall -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Length -gt 500MB -and $_.Extension -match '^\.(gguf|strata|safetensors|bin)$' }
  foreach ($file in $bigOnC) {
    Write-Output ("  WAARSCHUWING groot modelbestand op C:: {0} ({1})" -f $file.FullName, (Format-Gb $file.Length))
  }
  if (-not $bigOnC) { Write-Output "  C: geen grote modelbestanden in de Strata-installatie (goed)." }
}

if (-not $Apply) {
  Write-Output "Dry-run. Oud Alder-modelbeslag: $(Format-Gb $legacyBytes). Gebruik -Apply om dit te verwijderen."
  exit 0
}

if ($removeList.Count -eq 0) {
  Write-Output "Geen oud Alder-modelbeslag gevonden; niets te verwijderen."
  exit 0
}
foreach ($item in $removeList) {
  Remove-Item -LiteralPath $item.Path -Recurse -Force
  Write-Output ("  verwijderd: {0} ({1})" -f $item.Path, (Format-Gb $item.Bytes))
}
Write-Output ("Klaar: {0} vrijgemaakt voor het actieve model." -f (Format-Gb $legacyBytes))
