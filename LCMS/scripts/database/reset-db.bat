@echo off
rem XOA TOAN BO du lieu LCMS roi tao lai database trong.
if "%PGUSER%"=="" set PGUSER=postgres
if "%PGHOST%"=="" set PGHOST=localhost
if "%PGPORT%"=="" set PGPORT=5432
set /p ANS=Thao tac nay XOA database lcms. Go YES de tiep tuc: 
if /I not "%ANS%"=="YES" (echo Da huy. & exit /b 1)
psql -h %PGHOST% -p %PGPORT% -U %PGUSER% -c "DROP DATABASE IF EXISTS lcms"
psql -h %PGHOST% -p %PGPORT% -U %PGUSER% -c "CREATE DATABASE lcms ENCODING 'UTF8'"
echo Da tao lai database trong. Khoi dong backend de nap schema va du lieu demo.
