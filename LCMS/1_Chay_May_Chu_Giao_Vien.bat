@echo off
chcp 65001 >nul
title LCMS - MÁY CHỦ GIÁO VIÊN (SERVER DESKTOP)
echo =========================================================================
echo        LCMS - HỆ THỐNG QUẢN LÝ PHÒNG MÁY (MÁY CHỦ GIÁO VIÊN)
echo        Học phần: Lập trình mạng - Giao diện Java Swing & TCP Socket
echo =========================================================================
echo.
echo [*] Đang khởi động Máy chủ TCP Socket trên cổng 9090...
echo [*] Đang mở giao diện Quản lý Phòng máy (Java Swing Desktop)...
echo.
java -jar Server/target/lcms-server.jar
pause
