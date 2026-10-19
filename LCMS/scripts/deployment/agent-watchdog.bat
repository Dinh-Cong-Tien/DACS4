@echo off
chcp 65001 >nul
title LCMS - WATCHDOG TIẾN TRÌNH AGENT
echo =========================================================================
echo        LCMS - TIẾN TRÌNH GIÁM SÁT VÀ HỒI SINH AGENT (WATCHDOG)
echo =========================================================================
echo [*] Watchdog đang giám sát tiến trình Agent...
echo [*] Nếu Agent bị tắt lén hoặc crash, Watchdog sẽ tự khởi động lại sau 5s.
echo.

:loop
timeout /t 5 /nobreak >nul
powershell -Command "if (!(Get-CimInstance Win32_Process -Filter \"Name = 'javaw.exe'\" | Where-Object { $_.CommandLine -like '*lcms-agent.jar*' })) { exit 1 } else { exit 0 }"
if errorlevel 1 (
    echo [!] CẢNH BÁO: Phát hiện Agent đã bị tắt! Đang tự động hồi sinh tiến trình...
    wscript "%~dp0run-agent-silent.vbs"
    echo [*] Đã khởi chạy lại Agent thành công!
)
goto loop
