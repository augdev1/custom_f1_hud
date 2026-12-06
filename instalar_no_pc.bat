@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Instalador e Configurador F1 24 Custom HUD

set "AUTO_MODE=0"
if /i "%~1"=="--auto" set "AUTO_MODE=1"

echo ========================================================
echo       CONFIGURACAO AUTOMATICA - F1 24 CUSTOM HUD
echo                (Desenvolvido por augrocky)
echo ========================================================
echo.

:: 1. Localiza Python 3.10+ real (ignorando o atalho vazio da Microsoft Store)
echo [1/5] Verificando instalacao do Python 3 no sistema...
set "PY_CMD="

python -c "import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)" >nul 2>&1
if !ERRORLEVEL! EQU 0 set "PY_CMD=python"

if "!PY_CMD!"=="" (
    py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3,10) else 1)" >nul 2>&1
    if !ERRORLEVEL! EQU 0 set "PY_CMD=py -3"
)

if "!PY_CMD!"=="" (
    for %%V in (313 312 311 310) do (
        if "!PY_CMD!"=="" if exist "%LOCALAPPDATA%\Programs\Python\Python%%V\python.exe" (
            set "PY_CMD="%LOCALAPPDATA%\Programs\Python\Python%%V\python.exe""
        )
        if "!PY_CMD!"=="" if exist "%ProgramFiles%\Python%%V\python.exe" (
            set "PY_CMD="%ProgramFiles%\Python%%V\python.exe""
        )
    )
)

if "!PY_CMD!"=="" (
    echo [AVISO] Python 3.10+ nao detectado neste PC!
    echo Tentando instalar Python 3.12 automaticamente via winget...
    where winget >nul 2>&1
    if !ERRORLEVEL! EQU 0 (
        winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements
        if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
            set "PY_CMD="%LOCALAPPDATA%\Programs\Python\Python312\python.exe""
        ) else if exist "%ProgramFiles%\Python312\python.exe" (
            set "PY_CMD="%ProgramFiles%\Python312\python.exe""
        ) else (
            py -3 --version >nul 2>&1 && set "PY_CMD=py -3"
        )
    )
)

if "!PY_CMD!"=="" (
    echo.
    echo ERRO: Python 3.10+ nao encontrado neste computador!
    echo Baixe e instale em: https://www.python.org/downloads/
    echo IMPORTANTE: Marque a opcao "Add python.exe to PATH" na instalacao.
    pause
    exit /b 1
)

echo    [OK] Python detectado: !PY_CMD!
echo.

:: 2. Verifica Microsoft Edge WebView2 Runtime (necessario para janela transparente no Windows)
echo [2/5] Verificando Microsoft Edge WebView2 Runtime...
reg query "HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    reg query "HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" >nul 2>&1
)
if !ERRORLEVEL! NEQ 0 (
    where winget >nul 2>&1
    if !ERRORLEVEL! EQU 0 (
        echo    Instalando Microsoft Edge WebView2 Runtime...
        winget install -e --id Microsoft.EdgeWebView2Runtime --silent --accept-package-agreements --accept-source-agreements >nul 2>&1
    )
)
echo    [OK] WebView2 Runtime verificado.
echo.

:: 3. Cria ou repara .venv (caso a pasta tenha vindo copiada de outro PC)
echo [3/5] Preparando ambiente virtual isolado (.venv)...
set "VENV_VALID=0"
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" -c "import sys; print(sys.executable)" >nul 2>&1
    if !ERRORLEVEL! EQU 0 set "VENV_VALID=1"
)

if "!VENV_VALID!"=="0" (
    if exist ".venv" (
        echo    Ambiente .venv de outro PC detectado. Recriando para este computador...
        rmdir /s /q ".venv" >nul 2>&1
    )
    !PY_CMD! -m venv .venv
    if not exist ".venv\Scripts\python.exe" (
        echo ERRO ao criar ambiente virtual .venv! Verifique permissoes de escrita na pasta.
        pause
        exit /b 1
    )
    echo    [OK] Novo ambiente virtual criado para este PC.
) else (
    echo    [OK] Ambiente virtual valido neste PC.
)
echo.

:: 4. Garante pip e instala dependencias do requirements.txt
echo [4/5] Instalando dependencias (FastAPI, Uvicorn, PyWebView, PythonNet)...
".venv\Scripts\python.exe" -m pip --version >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    ".venv\Scripts\python.exe" -m ensurepip --upgrade >nul 2>&1
)
".venv\Scripts\python.exe" -m pip install --upgrade pip --quiet >nul 2>&1
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if !ERRORLEVEL! NEQ 0 (
    echo ERRO ao instalar dependencias! Verifique sua conexao com a internet.
    pause
    exit /b 1
)
echo    [OK] Dependencias instaladas e prontas.
echo.

:: 5. Gera atalho atualizado na Area de Trabalho deste PC
echo [5/5] Criando atalho na Area de Trabalho...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\create_desktop_shortcut.ps1" >nul 2>&1
echo    [OK] Atalho "F1 24 Custom HUD" atualizado na Area de Trabalho.
echo.

echo ========================================================
echo        CONFIGURACAO CONCLUIDA COM SUCESSO!
echo ========================================================
echo.
echo  - Para jogar com a HUD flutuante: abra "iniciar_hud.bat" ou o atalho na Area de Trabalho
echo  - Para personalizar no navegador: abra "iniciar_studio.bat" (http://localhost:8765)
echo  - No F1 24: Telemetria UDP Ligada ^| IP 127.0.0.1 ^| Porta 20777 ^| 2024 ^| 60 Hz
echo  - Tecla F8: Trava/Destrava o clique na HUD durante a corrida
echo ========================================================
echo.

if "!AUTO_MODE!"=="0" pause
exit /b 0
