@echo off
REM ==== Kiem tra duong mang tu may nay toi Central Server (docs/09 Muc 6) ====
REM Cach dung:  scripts\check_connection.bat <IP Server> [cong TCP Agent] [cong HTTP]
REM   Vd:       scripts\check_connection.bat 10.147.17.5
REM Chi DOC thong tin mang, khong thay doi cau hinh, khong can quyen Administrator.
REM Ma thoat: 0 = TCP Agent (8888) thong, 1 = loi tham so / khong thong.
setlocal EnableExtensions
if "%~1"=="" (
    echo Cach dung: %~nx0 ^<IP Server^> [cong TCP Agent, mac dinh 8888] [cong HTTP, mac dinh 8080]
    exit /b 1
)
set "TCP=%~2"
if "%TCP%"=="" set "TCP=8888"
set "HTTP=%~3"
if "%HTTP%"=="" set "HTTP=8080"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0check_connection.ps1" -ServerHost "%~1" -TcpPort %TCP% -HttpPort %HTTP%
set "RC=%ERRORLEVEL%"
endlocal & exit /b %RC%
