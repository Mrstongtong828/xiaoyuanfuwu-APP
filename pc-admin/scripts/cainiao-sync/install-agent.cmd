@echo off
setlocal
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-agent.ps1"
set EXIT_CODE=%ERRORLEVEL%
echo.
if not "%EXIT_CODE%"=="0" echo Installation failed. Review the message above.
if "%EXIT_CODE%"=="0" echo Installation completed. You can close this window.
pause
exit /b %EXIT_CODE%
