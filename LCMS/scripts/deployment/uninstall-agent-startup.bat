@echo off
chcp 65001 >nul
title LCMS - GỠ BỎ TỰ KHỞI ĐỘNG CÙNG WINDOWS
echo =========================================================================
echo        LCMS - GỠ BỎ AGENT KHỎI KHỞI ĐỘNG WINDOWS
echo =========================================================================
echo.

set STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
set SHORTCUT_PATH=%STARTUP_DIR%\LCMS_Agent_Silent.lnk

if exist "%SHORTCUT_PATH%" (
    del "%SHORTCUT_PATH%"
    echo [*] Đã gỡ bỏ thành công khỏi thư mục Startup!
) else (
    echo [*] Không tìm thấy lối tắt khởi động trong Startup.
)
echo.
pause
