@echo off
setlocal
set "ROOT=%~dp0"
set "SOURCE=%ROOT%omnigen2-source"
set "MODEL=%ROOT%OmniGen2-model"
set "VENV=%ROOT%.venv"
set "REVISION=18e6f9d5271b517fcb32e999f10df943ae9b8f20"

echo This installs OmniGen2 into:
echo   %MODEL%
echo The model download is large. Make sure the E: drive has ample free space.
set /p "CONFIRM=Continue? Type Y: "
if /i not "%CONFIRM%"=="Y" exit /b 1

where git >nul 2>nul || (echo Git for Windows is required. & pause & exit /b 1)
where curl.exe >nul 2>nul || (echo curl is required to download cloudflared. & pause & exit /b 1)
py -3.11 --version >nul 2>nul || (echo Python 3.11 is required. & pause & exit /b 1)

if not exist "%ROOT%cloudflared.exe" (
  echo Downloading Cloudflare Tunnel client...
  curl.exe -fL --retry 3 "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -o "%ROOT%cloudflared.exe"
  if errorlevel 1 goto :failed
)

if not exist "%VENV%\Scripts\python.exe" py -3.11 -m venv "%VENV%"
if errorlevel 1 goto :failed
call "%VENV%\Scripts\activate.bat"
set "HF_HOME=%ROOT%hf-cache"
python -m pip install --upgrade pip
if errorlevel 1 goto :failed
python -m pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cu124
if errorlevel 1 goto :failed

if not exist "%SOURCE%\.git" git clone https://github.com/VectorSpaceLab/OmniGen2.git "%SOURCE%"
if errorlevel 1 goto :failed
git -C "%SOURCE%" checkout --detach %REVISION%
if errorlevel 1 goto :failed
python -m pip install -r "%SOURCE%\requirements.txt"
if errorlevel 1 goto :failed

python -c "from huggingface_hub import snapshot_download; snapshot_download(repo_id='OmniGen2/OmniGen2', local_dir=r'%MODEL%')"
if errorlevel 1 goto :failed
if not exist "%ROOT%server.token" python -c "import secrets; from pathlib import Path; Path(r'%ROOT%server.token').write_text(secrets.token_urlsafe(32), encoding='ascii')"
if errorlevel 1 goto :failed

echo.
echo Installation complete. Run launch.bat to start the PC model and temporary tunnel.
pause
exit /b 0

:failed
echo.
echo Installation failed. Read the error above, fix it, then run install.bat again.
pause
exit /b 1
