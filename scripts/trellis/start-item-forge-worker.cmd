@echo off
rem Alders Hollow: TRELLIS item-forge worker met watchdog-lus.
rem Start verborgen via de Startup-map (AldersHollowItemForge.vbs) of via trellis-health.py --guard.
rem De token staat in de gebruikersvariabele TRELLIS_WORKER_TOKEN (niet in git).
setlocal
title AldersHollow item-forge worker
cd /d "%~dp0..\.."

if not defined ALDER_API_BASE set "ALDER_API_BASE=https://alder.tovie.it.com"
if not defined TRELLIS_WORKER_TOKEN (
  for /f "tokens=2,*" %%A in ('reg query "HKCU\Environment" /v TRELLIS_WORKER_TOKEN 2^>nul ^| findstr /i "TRELLIS_WORKER_TOKEN"') do set "TRELLIS_WORKER_TOKEN=%%B"
)
set "ALDER_ITEM_FORGE_LOG=%LOCALAPPDATA%\AldersHollow\item-forge-worker.log"
set "TRELLIS_WORKER_STATUS_FILE=D:\trellis2\logs\item-forge-status.json"
set "TRELLIS_WORKER_LOCK_FILE=D:\trellis2\logs\item-forge-worker.lock"

:loop
"D:\trellis2\venv\Scripts\python.exe" "scripts\trellis\item-forge-worker.py" --poll 5 --pause-file "D:\trellis2\logs\comfyui-pause.flag" --status-file "%TRELLIS_WORKER_STATUS_FILE%" --lock-file "%TRELLIS_WORKER_LOCK_FILE%" >> "%ALDER_ITEM_FORGE_LOG%" 2>&1
if "%ERRORLEVEL%"=="3" exit /b 0
rem Korte pauze zodat een fataal probleem (bijv. token) niet in een strakke lus logt.
ping -n 11 127.0.0.1 >nul
goto loop
