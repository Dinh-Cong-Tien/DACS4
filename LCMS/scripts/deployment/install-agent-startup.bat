@echo off
chcp 65001 >nul
title LCMS - CÀI ĐẶT TỰ KHỞI ĐỘNG CÙNG WINDOWS
echo =========================================================================
echo        LCMS - ĐĂNG KÝ AGENT TỰ ĐỘNG CHẠY KHI MỞ MÁY TÍNH
echo =========================================================================
echo.

set STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
set SHORTCUT_PATH=%STARTUP_DIR%\LCMS_Agent_Silent.lnk
set TARGET_VBS=%~dp0run-agent-silent.vbs

echo [*] Đang tạo lối tắt tự khởi động trong thư mục Startup...
powershell -Command "$s = (New-Object -COM WScript.Shell).CreateShortcut('%SHORTCUT_PATH%'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%TARGET_VBS%\"'; $s.Save()"

if exist "%SHORTCUT_PATH%" (
    echo [*] Cài đặt thành công! Từ bây giờ, mỗi khi máy tính bật lên, Agent sẽ tự động chạy ngầm.
) else (
    echo [!] Không thể tạo shortcut trong Startup.
)
echo.
pause
