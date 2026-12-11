@echo off
REM Khoi tao CSDL tren PostgreSQL CAI TRUC TIEP (khong dung Docker).
REM Can mat khau tai khoan "postgres" (superuser) - psql se hoi.
REM Tao role labmaster + database hybrid_labmaster, roi chay db\init.sql.
setlocal
REM Chay duoc o 2 noi: scripts\ cua ma nguon (db\init.sql o thu muc cha) hoac goi phat hanh release\Server (db\init.sql canh script)
if exist "%~dp0db\init.sql" (pushd "%~dp0") else (pushd "%~dp0..")
if not exist ".env" copy ".env.example" ".env" >nul

set "PSQL=psql"
where psql >nul 2>nul
if errorlevel 1 (
    for /d %%v in ("C:\Program Files\PostgreSQL\*") do if exist "%%v\bin\psql.exe" set "PSQL=%%v\bin\psql.exe"
)
echo Dung psql: %PSQL%
set PGCLIENTENCODING=UTF8

"%PSQL%" -h localhost -U postgres -d postgres -v ON_ERROR_STOP=1 -c "DO $$BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='labmaster') THEN CREATE ROLE labmaster LOGIN PASSWORD 'labmaster_secret'; END IF; END$$;" || goto :fail
"%PSQL%" -h localhost -U postgres -d postgres -tc "SELECT 1 FROM pg_database WHERE datname='hybrid_labmaster'" | findstr 1 >nul || "%PSQL%" -h localhost -U postgres -d postgres -c "CREATE DATABASE hybrid_labmaster OWNER labmaster ENCODING 'UTF8' TEMPLATE template0" || goto :fail

set PGPASSWORD=labmaster_secret
"%PSQL%" -h localhost -U labmaster -d hybrid_labmaster -v ON_ERROR_STOP=1 -f db\init.sql || goto :fail
echo.
echo [OK] Database hybrid_labmaster da san sang (user labmaster / labmaster_secret).
popd
pause
exit /b 0

:fail
echo [!] Khoi tao that bai - xem loi o tren.
popd
pause
exit /b 1
