@echo off
chcp 65001 >nul
echo =========================================================================
echo  Đang khởi động 4 máy sinh viên (PC-01, PC-02, PC-03, PC-04) kết nối...
echo =========================================================================

start "PC-01" cmd /c "set LCMS_AGENT_DEVICE_CODE=PC-01& set LCMS_AGENT_AGENT_ID=agent-PC-01& set LCMS_AGENT_SECRET=lcms-secret-PC-01& java -jar Client_Agent/target/lcms-agent.jar"
timeout /t 2 /nobreak >nul

start "PC-02" cmd /c "set LCMS_AGENT_DEVICE_CODE=PC-02& set LCMS_AGENT_AGENT_ID=agent-PC-02& set LCMS_AGENT_SECRET=lcms-secret-PC-02& java -jar Client_Agent/target/lcms-agent.jar"
timeout /t 2 /nobreak >nul

start "PC-03" cmd /c "set LCMS_AGENT_DEVICE_CODE=PC-03& set LCMS_AGENT_AGENT_ID=agent-PC-03& set LCMS_AGENT_SECRET=lcms-secret-PC-03& java -jar Client_Agent/target/lcms-agent.jar"
timeout /t 2 /nobreak >nul

start "PC-04" cmd /c "set LCMS_AGENT_DEVICE_CODE=PC-04& set LCMS_AGENT_AGENT_ID=agent-PC-04& set LCMS_AGENT_SECRET=lcms-secret-PC-04& java -jar Client_Agent/target/lcms-agent.jar"

echo.
echo [*] Đã khởi chạy xong các máy trạm sinh viên! Hãy xem giao diện Máy chủ Giáo viên!
pause
