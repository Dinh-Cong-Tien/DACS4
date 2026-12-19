@echo off
REM ==== Chay Central Server tu GOI PHAT HANH (release\Server\start_server.bat) ====
REM Thu muc nay gom: labmaster-server.jar, start_server.bat, .env.example, setup_db_local.bat, db\init.sql,
REM setup_server_firewall.bat. Cau hinh doc tu .env NAM CANH file jar (khong can ma nguon / Maven).
REM Du lieu (de bai tap, bai nop, anh bang chung, file da gui) luu trong thu muc data\ canh file jar.
setlocal
cd /d "%~dp0"

where java >nul 2>nul
if errorlevel 1 (
    echo [!] Chua cai Java. Cai JDK/JRE 17 tro len ^(vd. Eclipse Temurin 17^) roi chay lai.
    pause
    exit /b 1
)

if not exist "labmaster-server.jar" (
    echo [!] Khong thay labmaster-server.jar canh script nay.
    pause
    exit /b 1
)

if not exist ".env" (
    if not exist ".env.example" (
        echo [!] Thieu file .env ^(va .env.example^) canh labmaster-server.jar.
        pause
        exit /b 1
    )
    copy /Y ".env.example" ".env" >nul
    echo [i] Da tao .env tu .env.example. Nen doi JWT_SECRET va AGENT_HANDSHAKE_SECRET
    echo     ^(AGENT_HANDSHAKE_SECRET phai TRUNG "SecretToken" trong appsettings.json cua Agent^).
    echo.
)

echo === Hybrid LabMaster - Central Server
echo     TCP 8888 ^(may tram^), HTTP/WebSocket 8080 ^(Admin App^), UDP 8889 ^(may tram tu tim Server^).
echo     Dong cua so nay hoac bam Ctrl+C de tat Server.
echo.
REM spring.config.import tren dong lenh: doc .env canh jar (application.yml mac dinh doc ..\.env khi chay tu server\)
java -Dfile.encoding=UTF-8 -jar labmaster-server.jar "--spring.config.import=optional:file:./.env[.properties]"
echo.
echo [i] Server da dung ^(ma thoat %ERRORLEVEL%^). Loi "UnsupportedClassVersionError" = Java cu hon 17.
pause
