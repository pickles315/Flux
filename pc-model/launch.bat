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
where tailscale >nul 2>nul || (
  echo Install Tailscale on the PC and phone, and sign into the same account.
  pause
  exit /b 1
)

set /p "FLUX_PC_TOKEN="<"%ROOT%server.token"
set "FLUX_MODEL_PATH=%ROOT%OmniGen2-model"
set "OMNIGEN2_SOURCE=%ROOT%omnigen2-source"
set "HF_HOME=%ROOT%hf-cache"
set "FLUX_PC_PORT=8765"

tailscale serve --bg http://127.0.0.1:8765
if errorlevel 1 (
  echo Could not configure private Tailscale Serve. Check that Tailscale is signed in.
  pause
  exit /b 1
)

echo.
echo Use the HTTPS Tailscale Serve URL printed above in Flux Settings.
echo The URL is private to devices signed into your Tailscale network.
echo Keep this window open. Closing it stops the model server.
echo.
"%ROOT%.venv\Scripts\python.exe" "%ROOT%server.py"
pause
