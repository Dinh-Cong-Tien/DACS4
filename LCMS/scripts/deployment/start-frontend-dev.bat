@echo off
cd /d "%~dp0..\..\frontend"
if not exist node_modules call npm install --no-audit --no-fund
call npm run dev
