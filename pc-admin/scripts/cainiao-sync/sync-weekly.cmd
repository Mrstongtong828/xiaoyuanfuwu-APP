@echo off
cd /d "%~dp0"
node sync.mjs run >> sync.log 2>&1
