@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    py -3.12 -m venv .venv
    if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" -X utf8 setup_voice.py
if errorlevel 1 goto failed
if /i "%~1"=="--setup-only" exit /b 0
".venv\Scripts\python.exe" -X utf8 voice.py
if errorlevel 1 goto failed
exit /b 0

:failed
echo Setup or startup failed. Check Python 3.12 x64, py launcher, curl and network access.
if not defined CI pause
exit /b 1
