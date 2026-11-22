@echo off
REM ==== Dung LabAgent dang chay ngam tren may sinh vien / may test ====
echo ===================================================
echo   DUNG HYBRID LABMASTER AGENT
echo ===================================================
tasklist /FI "IMAGENAME eq LabAgent.exe" 2>nul | find /I "LabAgent.exe" >nul
if errorlevel 1 (
    echo [i] LabAgent khong dang chay tren may nay.
) else (
    taskkill /F /IM LabAgent.exe >nul 2>&1
    echo [OK] Da dung LabAgent.exe thanh cong!
)
echo ===================================================
timeout /t 2 >nul
