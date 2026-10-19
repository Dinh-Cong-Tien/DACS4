@echo off
chcp 65001 >nul
title 1. KHỞI ĐỘNG HỆ THỐNG MÁY GIÁO VIÊN - LCMS CENTRAL SERVER

echo ========================================================
echo   HỆ THỐNG QUẢN LÝ PHÒNG MÁY LCMS - MÁY GIÁO VIÊN
echo ========================================================
echo.

set "SOURCE_DIR=%~dp0"
set "SERVER_JAR=%SOURCE_DIR%Server\target\lcms-server.jar"

if not exist "%SERVER_JAR%" (
    echo [LỖI] Chưa tìm thấy file Server/target/lcms-server.jar.
    echo Đang tự động biên dịch lại mã nguồn Server...
    cd /d "%SOURCE_DIR%Server"
    call mvn clean package -DskipTests
    cd /d "%SOURCE_DIR%"
)

echo [1/3] Đang tìm địa chỉ IP Mạng LAN của máy này...
for /f "tokens=4" %%a in ('route print^|find " 0.0.0.0"') do (
    set "MY_IP=%%a"
)

echo.
echo ========================================================
echo   ĐỊA CHỈ MÁY GIÁO VIÊN: %MY_IP%
echo   - Cổng điều hành Web:     http://localhost:5173
echo   - Cổng mạng LAN:          http://%MY_IP%:5173
echo   - Cổng tải nhanh Agent:   http://%MY_IP%:8080/setup
echo ========================================================
echo.

echo [2/3] Đang khởi động LCMS Central Server (Spring Boot)...
start "LCMS Server (Port 8080 & 9090 & 9091)" java -jar "%SERVER_JAR%"

echo [3/3] Đang mở trình duyệt điều hành phòng máy...
timeout /t 3 >nul
start http://localhost:5173/teacher

echo.
echo [HOÀN TẤT] Hệ thống phòng máy đã sẵn sàng!
echo Nhấn phím bất kỳ để đóng cửa sổ này (Server vẫn chạy ngầm bên cạnh).
pause >nul
