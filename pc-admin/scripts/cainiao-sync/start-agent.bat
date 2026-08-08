@echo off
setlocal
title Campus Cainiao Sync Agent
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Run install-agent.cmd first.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies...
  call npm ci --omit=dev --registry=https://registry.npmmirror.com
  if errorlevel 1 exit /b 1
)
echo Cainiao sync agent: http://127.0.0.1:8787
echo Keep this window open. Press Ctrl+C to stop.
node sync.mjs server
pause
