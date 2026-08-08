@echo off
cd /d "%~dp0"
start "" /min node sync.mjs server
