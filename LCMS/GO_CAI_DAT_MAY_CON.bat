@echo off
chcp 65001 >nul
title GỠ CÀI ĐẶT MÁY CON - LCMS CLIENT AGENT

net session >nul 2>&1
if %errorLevel% neq 0 (
    powershell -Command "Start-Process cmd -ArgumentList '/c \"\"%~f0\"\"' -Verb RunAs"
    exit /b
)

echo ========================================================
echo   ĐANG GỠ BỎ LCMS CLIENT AGENT KHỎI MÁY TÍNH...
echo ========================================================
echo.

echo [1/4] Dừng các tiến trình Agent đang chạy ngầm...
taskkill /F /IM javaw.exe /FI "WINDOWTITLE eq LCMS*" >nul 2>&1
wmic process where "commandline like '%%lcms-agent.jar%%'" call terminate >nul 2>&1

echo [2/4] Xóa tác vụ tự khởi động Windows...
schtasks /delete /tn "LCMS_Agent_Startup" /f >nul 2>&1

echo [3/4] Xóa cấu hình tường lửa Windows Firewall...
netsh advfirewall firewall delete rule name="LCMS Agent TCP" >nul 2>&1
netsh advfirewall firewall delete rule name="LCMS Agent UDP Discovery" >nul 2>&1
netsh advfirewall firewall delete rule name="LCMS Agent Outbound" >nul 2>&1

echo [4/4] Dọn dẹp tệp tin cài đặt C:\ProgramData\LCMS...
rd /s /q "C:\ProgramData\LCMS" >nul 2>&1

echo.
echo ========================================================
echo   ĐÃ GỠ BỎ HOÀN TOÀN LCMS AGENT KHỎI MÁY TÍNH!
echo ========================================================
echo.
timeout /t 5
