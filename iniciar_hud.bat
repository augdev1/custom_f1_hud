@echo off
setlocal
cd /d "%~dp0"
set API_HOST=127.0.0.1
set API_PORT=8765
set HUD_BACKEND_PORT=8765

:: 1. Valida se .venv existe E funciona neste PC (auto-repara se copiado de outro PC)
".venv\Scripts\python.exe" -c "import fastapi, uvicorn, webview, websockets" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    call "%~dp0instalar_no_pc.bat" --auto
    if %ERRORLEVEL% NEQ 0 exit /b 1
)

:: 2. Abre o overlay (run_overlay.py ja garante o servidor UDP 20777 + HTTP/WS 8765 em segundo plano)
if exist ".venv\Scripts\pythonw.exe" (
    start "" ".venv\Scripts\pythonw.exe" "%~dp0run_overlay.py"
) else (
    start /min "" ".venv\Scripts\python.exe" "%~dp0run_overlay.py"
)
exit /b 0
