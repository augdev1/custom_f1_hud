@echo off
setlocal
title F1 24 Custom HUD - Reiniciar Sistema
cd /d "%~dp0"
set API_HOST=127.0.0.1
set API_PORT=8765
set HUD_BACKEND_PORT=8765

echo ========================================================
echo       REINICIANDO F1 24 CUSTOM HUD ^& BACKEND
echo ========================================================
echo.

:: 0. Garante que o ambiente .venv funciona neste PC
".venv\Scripts\python.exe" -c "import fastapi, uvicorn, webview, websockets" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    call "%~dp0instalar_no_pc.bat" --auto
    if %ERRORLEVEL% NEQ 0 exit /b 1
)

echo [1/3] Encerrando processos antigos da HUD e servidor...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*backend.server*' -or $_.CommandLine -like '*backend.server:app*' -or $_.CommandLine -like '*run_overlay*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
timeout /t 1 /nobreak >nul

echo [2/3] Iniciando servidor de telemetria (UDP 20777 / HTTP 8765)...
powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -WorkingDirectory '%~dp0' -FilePath '%~dp0.venv\Scripts\python.exe' -ArgumentList '-m','backend.server'" >nul 2>&1
for /L %%I in (1,1,15) do (
    curl.exe -s -f http://127.0.0.1:8765/health >nul 2>&1 && goto :BACKEND_UP
    ping 127.0.0.1 -n 2 >nul
)

:BACKEND_UP
echo [3/3] Abrindo overlay transparente sobre o F1 24...
if exist ".venv\Scripts\pythonw.exe" (
    start "" ".venv\Scripts\pythonw.exe" "%~dp0run_overlay.py"
) else (
    start /min "" ".venv\Scripts\python.exe" "%~dp0run_overlay.py"
)

echo.
echo ========================================================
echo HUD Reiniciada com Sucesso! Telemetria ativa na porta 20777
echo ========================================================
timeout /t 2 >nul
exit /b 0
