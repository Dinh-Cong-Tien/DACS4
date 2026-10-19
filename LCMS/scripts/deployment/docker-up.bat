@echo off
cd /d "%~dp0..\.."
if not exist .env copy .env.example .env >nul
if "%~1"=="--agents" (docker compose --profile agents up -d --build) else (docker compose up -d --build)
echo Dashboard: http://localhost:8081   (admin / Admin@123)
