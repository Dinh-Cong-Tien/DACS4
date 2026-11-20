@echo off
REM Chay duoc tu bat ky thu muc nao: luon chuyen ve thu muc goc du an (chua docker-compose.yml va .env)
pushd "%~dp0.."
if not exist ".env" (
    echo [!] Chua co file .env - dang tao tu .env.example
    copy ".env.example" ".env" >nul
)
echo Starting PostgreSQL Container for Hybrid LabMaster...
docker compose up -d postgres
echo Database is running on localhost:5432 (init: db\init.sql, chi chay khi volume con trong)
popd
pause
