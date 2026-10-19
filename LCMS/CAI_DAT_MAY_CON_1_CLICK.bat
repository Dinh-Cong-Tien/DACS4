@echo off
chcp 65001 >nul
title CÀI ĐẶT MÁY CON TỰ ĐỘNG - LCMS CLIENT AGENT

:: Kiểm tra quyền Administrator, nếu chưa có thì tự động xin quyền UAC
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo ========================================================
    echo   Đang yêu cầu quyền Administrator để cài đặt...
    echo ========================================================
    powershell -Command "Start-Process cmd -ArgumentList '/c \"\"%~f0\"\"' -Verb RunAs"
    exit /b
)

echo ========================================================
echo   HỆ THỐNG QUẢN LÝ PHÒNG MÁY LCMS - BỘ CÀI ĐẶT MÁY TRẠM
echo ========================================================
echo.
echo [1/5] Khởi tạo thư mục cài đặt hệ thống C:\ProgramData\LCMS ...
if not exist "C:\ProgramData\LCMS" mkdir "C:\ProgramData\LCMS"

echo [2/5] Sao chép tệp chương trình và kịch bản chạy ngầm...
set "SOURCE_DIR=%~dp0"
if exist "%SOURCE_DIR%Client_Agent\target\lcms-agent.jar" (
    copy /Y "%SOURCE_DIR%Client_Agent\target\lcms-agent.jar" "C:\ProgramData\LCMS\lcms-agent.jar" >nul
) else if exist "%SOURCE_DIR%lcms-agent.jar" (
    copy /Y "%SOURCE_DIR%lcms-agent.jar" "C:\ProgramData\LCMS\lcms-agent.jar" >nul
) else (
    echo [LỖI] Không tìm thấy file lcms-agent.jar! Vui lòng biên dịch trước.
    pause
    exit /b 1
)

:: Tạo file chạy ngầm run-silent.vbs trong ProgramData
(
    echo Set WshShell = CreateObject^("WScript.Shell"^)
    echo Set fso = CreateObject^("Scripting.FileSystemObject"^)
    echo jarPath = "C:\ProgramData\LCMS\lcms-agent.jar"
    echo If Not fso.FileExists^(jarPath^) Then WScript.Quit
    echo ' Chay javaw khong cua so đen ^(WindowStyle 0^)
    echo WshShell.Run "javaw -Dlcms.server.host=auto -jar """ ^& jarPath ^& """", 0, False
) > "C:\ProgramData\LCMS\run-silent.vbs"

echo [3/5] Cấu hình Windows Defender Firewall (Mở thông mạng LAN)...
netsh advfirewall firewall delete rule name="LCMS Agent TCP" >nul 2>&1
netsh advfirewall firewall add rule name="LCMS Agent TCP" dir=in action=allow protocol=TCP localport=9090 >nul 2>&1
netsh advfirewall firewall delete rule name="LCMS Agent UDP Discovery" >nul 2>&1
netsh advfirewall firewall add rule name="LCMS Agent UDP Discovery" dir=in action=allow protocol=UDP localport=9091 >nul 2>&1
netsh advfirewall firewall add rule name="LCMS Agent Outbound" dir=out action=allow protocol=ANY >nul 2>&1

echo [4/5] Đăng ký tự động khởi động cùng Windows (Task Scheduler)...
schtasks /delete /tn "LCMS_Agent_Startup" /f >nul 2>&1
schtasks /create /tn "LCMS_Agent_Startup" /tr "wscript.exe C:\ProgramData\LCMS\run-silent.vbs" /sc onlogon /rl highest /f >nul 2>&1

echo [5/5] Kích hoạt Agent ngay lập tức...
wscript.exe "C:\ProgramData\LCMS\run-silent.vbs"

echo.
echo ========================================================
echo   CÀI ĐẶT THÀNH CÔNG 100%!
echo   - Agent đã được cài vào: C:\ProgramData\LCMS
echo   - Đã cấu hình tường lửa Windows Firewall thông mạng LAN
echo   - Tự động tìm IP máy giáo viên và tự khởi động cùng Windows
echo   - Đang chạy ngầm vô hình trên máy tính này.
echo ========================================================
echo.
timeout /t 5
