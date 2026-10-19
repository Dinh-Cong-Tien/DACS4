@echo off
chcp 65001 >nul
title LCMS - GIAO DIỆN WEB (REACT)
echo =========================================================================
echo        LCMS - GIAO DIỆN WEB QUẢN TRỊ (REACT + TYPESCRIPT)
echo =========================================================================
echo.
echo [*] Đang tự động mở trình duyệt tại: http://127.0.0.1:5173/login
start http://127.0.0.1:5173/login
echo [*] Đang khởi chạy máy chủ Web Node.js/Vite...
echo.
npm --prefix Web_Client run dev -- --host 127.0.0.1
pause
