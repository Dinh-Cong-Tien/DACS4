@echo off
REM ==== Go cai dat LabAgent (CHAY BANG QUYEN ADMINISTRATOR) ====
setlocal
net session >nul 2>&1
if errorlevel 1 (
    echo [!] Hay chuot phai - "Run as administrator".
    pause
    exit /b 1
)
taskkill /IM LabAgent.exe /F >nul 2>&1
reg delete "HKLM\Software\Microsoft\Windows\CurrentVersion\Run" /v HybridLabMasterAgent /f >nul 2>&1
reg delete "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System" /v HideFastUserSwitching /f >nul 2>&1
netsh advfirewall firewall delete rule name="LabMaster Multicast 5005" >nul 2>&1
netsh advfirewall firewall delete rule name="LabMaster Agent UDP" >nul 2>&1
rmdir /S /Q "C:\Program Files\HybridLabMaster\Agent" >nul 2>&1
rmdir "C:\Program Files\HybridLabMaster" >nul 2>&1
echo [OK] Da go LabAgent.
pause
