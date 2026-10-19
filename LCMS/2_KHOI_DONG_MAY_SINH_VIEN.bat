@echo off
chcp 65001 >nul
title 2. KHỞI ĐỘNG MÁY SINH VIÊN - LCMS CLIENT AGENT

echo ========================================================
echo   HỆ THỐNG QUẢN LÝ PHÒNG MÁY LCMS - MÁY SINH VIÊN
echo ========================================================
echo.

set "SOURCE_DIR=%~dp0"
set "AGENT_JAR=%SOURCE_DIR%Client_Agent\target\lcms-agent.jar"
if not exist "%AGENT_JAR%" set "AGENT_JAR=%SOURCE_DIR%lcms-agent.jar"
if not exist "%AGENT_JAR%" set "AGENT_JAR=C:\ProgramData\LCMS\lcms-agent.jar"

if not exist "%AGENT_JAR%" (
    echo [LỖI] Không tìm thấy file lcms-agent.jar!
    echo Vui lòng biên dịch Client_Agent hoặc chạy file CAI_DAT_MAY_CON_1_CLICK.bat trước.
    pause
    exit /b 1
)

echo [1/2] Đang kích hoạt LCMS Agent ngầm bằng javaw.exe...
echo [2/2] Tự động dò tìm địa chỉ IP máy chủ qua UDP Broadcast (Port 9091)...

start "" javaw -Dlcms.server.host=auto -jar "%AGENT_JAR%"

echo.
echo ========================================================
echo   MÁY CON ĐÃ ĐƯỢC KÍCH HOẠT THÀNH CÔNG!
echo   - Tên máy: %COMPUTERNAME%
echo   - Đang kết nối tới máy Giáo viên trong mạng LAN.
echo   - Cửa sổ này sẽ tự đóng trong 3 giây.
echo ========================================================
timeout /t 3 >nul
