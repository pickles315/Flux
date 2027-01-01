@echo off
setlocal
set "ROOT=%~dp0"
if not exist "%ROOT%.venv\Scripts\python.exe" (
  echo Run install.bat first.
  pause
  exit /b 1
)
if not exist "%ROOT%server.token" (
  echo Server token is missing. Run install.bat again.
  pause
  exit /b 1
)
if not exist "%ROOT%cloudflared.exe" (
  echo cloudflared.exe is missing. Run install.bat again.
  pause
  exit /b 1
)

set /p "FLUX_PC_TOKEN="<"%ROOT%server.token"
set "FLUX_MODEL_PATH=%ROOT%OmniGen2-model"
set "OMNIGEN2_SOURCE=%ROOT%omnigen2-source"
set "HF_HOME=%ROOT%hf-cache"
set "FLUX_PC_PORT=8765"

"%ROOT%.venv\Scripts\python.exe" "%ROOT%launch.py"
pause
