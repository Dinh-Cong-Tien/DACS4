@echo off
rem Tao database "lcms" (bang duoc backend tu tao khi khoi dong lan dau).
rem Can psql trong PATH (thuong o C:\Program Files\PostgreSQL\16\bin). Mat khau se duoc hoi.
if "%PGUSER%"=="" set PGUSER=postgres
if "%PGHOST%"=="" set PGHOST=localhost
if "%PGPORT%"=="" set PGPORT=5432
psql -h %PGHOST% -p %PGPORT% -U %PGUSER% -c "CREATE DATABASE lcms ENCODING 'UTF8'"
echo (Neu bao "already exists" thi database da co san - khong sao.)
