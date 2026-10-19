@echo off
chcp 65001 >nul
title LCMS - KHỞI ĐỘNG MÁY CON CHẠY NGẦM
echo =========================================================================
echo        LCMS - KHỞI CHẠY MÁY TRẠM SINH VIÊN CHẠY ẨN (BACKGROUND)
echo =========================================================================
echo.
echo [*] Đang khởi động Agent ở chế độ chạy ngầm (không hiện cửa sổ console)...
wscript "%~dp0scripts\deployment\run-agent-silent.vbs"
echo [*] Khởi động thành công! Agent đang chạy ngầm trong hệ thống.
echo [*] Máy tính này sẽ tự động xuất hiện trên màn hình Giáo viên với tên máy thật.
echo.
timeout /t 3 /nobreak >nul
