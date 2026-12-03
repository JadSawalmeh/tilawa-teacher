@echo off
rem Starts the Tilawa tajweed checker on this computer. Leave this window open while you practise.
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Setting up for the first time. This downloads a few GB and takes a while...
  python -m venv .venv || goto :fail
  ".venv\Scripts\python" -m pip install --upgrade pip
  ".venv\Scripts\python" -m pip install torch --index-url https://download.pytorch.org/whl/cu128 || goto :fail
  ".venv\Scripts\python" -m pip install -r requirements.txt || goto :fail
)
".venv\Scripts\python" server.py
pause
exit /b

:fail
echo Setup failed. Ask Claude for help and include the message above.
pause
