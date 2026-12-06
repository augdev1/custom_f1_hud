@echo off
setlocal
cd /d "%~dp0"
set API_HOST=127.0.0.1
set API_PORT=8765
set HUD_BACKEND_PORT=8765
title F1 24 Custom HUD Studio (Navegador)

:: 1. Valida se .venv existe E funciona neste PC (auto-repara se copiado de outro PC)
".venv\Scripts\python.exe" -c "import fastapi, uvicorn, websockets" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    call "%~dp0instalar_no_pc.bat" --auto
    if %ERRORLEVEL% NEQ 0 exit /b 1
)

:: 2. Garante servidor backend ativo na porta 8765 em segundo plano
curl.exe -s -f http://127.0.0.1:8765/health >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    powershell -NoProfile -Command "Start-Process -WindowStyle Hidden -WorkingDirectory '%~dp0' -FilePath '%~dp0.venv\Scripts\python.exe' -ArgumentList '-m','backend.server'" >nul 2>&1
    for /L %%I in (1,1,20) do (
        curl.exe -s -f http://127.0.0.1:8765/health >nul 2>&1 && goto :READY
        ping 127.0.0.1 -n 2 >nul
    )
)

:READY
:: 3. Abre o navegador padrao no Halo Studio
start "" "http://127.0.0.1:8765/"
exit /b 0
