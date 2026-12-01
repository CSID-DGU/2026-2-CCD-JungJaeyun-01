@echo off
setlocal
cd /d "%~dp0" || goto failed
title MeetPick
if not defined MEETPICK_PORT set "MEETPICK_PORT=5173"

if exist ".env" goto environment_ready
copy /-Y ".env.example" ".env" >nul || goto failed
echo Enter your API keys in .env, then save and close Notepad.
start "" /wait notepad.exe ".env"
:environment_ready

set "VENV_PY=.venv\Scripts\python.exe"
if exist "%VENV_PY%" goto check_dependencies
py -3 -c "import sys; sys.exit(sys.version_info < (3,11))" >nul 2>&1
if errorlevel 1 goto try_python
py -3 -m venv .venv || goto failed
goto install
:try_python
python -c "import sys; sys.exit(sys.version_info < (3,11))" >nul 2>&1
if errorlevel 1 goto no_python
python -m venv .venv || goto failed
goto install

:check_dependencies
"%VENV_PY%" -c "import fastapi, uvicorn, dotenv, httpx2, yaml" >nul 2>&1
if not errorlevel 1 goto run
:install
echo Installing MeetPick dependencies...
"%VENV_PY%" -m pip install -r "backend\requirements.txt" || goto failed

:run
echo Open http://localhost:%MEETPICK_PORT% in your browser.
if not defined MEETPICK_NO_BROWSER start "" cmd /d /c "timeout /t 5 /nobreak >nul & start http://localhost:%MEETPICK_PORT%"
cd backend || goto failed
"..\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port %MEETPICK_PORT%
if errorlevel 1 goto failed
exit /b 0

:no_python
echo MeetPick requires Python 3.11 or newer. Install Python and run this file again.
:failed
echo MeetPick could not start. Check the message above.
pause
exit /b 1
