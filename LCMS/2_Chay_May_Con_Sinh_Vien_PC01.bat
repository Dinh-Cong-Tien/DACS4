@echo off
chcp 65001 >nul
title LCMS - MÁY CON SINH VIÊN (PC-01)
echo =========================================================================
echo        LCMS - MÁY TRẠM SINH VIÊN (PC-01)
echo        Kết nối TCP Socket tới Máy chủ Giáo viên (Port 9090)
echo =========================================================================
echo.
set LCMS_AGENT_DEVICE_CODE=PC-01
set LCMS_AGENT_AGENT_ID=agent-PC-01
set LCMS_AGENT_SECRET=lcms-secret-PC-01
java -jar Client_Agent/target/lcms-agent.jar
pause
