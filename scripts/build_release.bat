@echo off
REM ==== Dong goi ca 3 thanh phan vao thu muc release\ (Task 6.1) ====
REM   release\Agent\     LabAgent.exe (self-contained, khong can cai .NET) + appsettings.json + cai / go / kiem tra mang
REM   release\AgentApp\  Agent "che do ung dung" cho may o MANG KHAC (khong can Administrator)
REM   release\Server\    labmaster-server.jar + start_server.bat + .env.example + setup_db_local.bat + db\ + tuong lua
REM   release\AdminApp\  AdminApp-Setup.exe
REM Moi thu muc co file HUONG_DAN_*.txt. Can: .NET 8 SDK (dotnet), JDK 17+, Node.js 18+.
REM Tuy chon: build_release.bat agent | server | admin   (chi dong goi 1 phan)
setlocal
pushd "%~dp0.."
set "ROOT=%CD%"
set "ONLY=%~1"
if not exist release mkdir release

if not "%ONLY%"=="" if /I not "%ONLY%"=="agent" goto :server

echo === [1/3] Agent ===
if exist release\Agent rmdir /S /Q release\Agent
dotnet publish agent\LabAgent\LabAgent.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=none -o release\Agent || goto :fail
copy /Y scripts\install_agent.bat release\Agent\ >nul || goto :fail
copy /Y scripts\uninstall_agent.bat release\Agent\ >nul || goto :fail
REM v1.4: kiem tra duong mang toi Server khi chay khac mang (docs/09 Muc 6)
copy /Y scripts\check_connection.bat release\Agent\ >nul || goto :fail
copy /Y scripts\check_connection.ps1 release\Agent\ >nul || goto :fail
copy /Y scripts\HUONG_DAN_AGENT.txt release\Agent\HUONG_DAN.txt >nul || goto :fail

REM v1.8.2 che do ung dung (docs/04 Muc 0b): may o MANG KHAC tu mo bang bieu tuong / tu Thoat, cai khong can Administrator.
REM appsettings lay tu scripts\agentapp.appsettings.json (ServerHost = IP Tailscale may chu, AppMode = true).
if exist release\AgentApp rmdir /S /Q release\AgentApp
dotnet publish agent\LabAgent\LabAgent.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=none -o release\AgentApp || goto :fail
copy /Y scripts\agentapp.appsettings.json release\AgentApp\appsettings.json >nul || goto :fail
copy /Y scripts\install_agent_app.bat release\AgentApp\ >nul || goto :fail
copy /Y scripts\uninstall_agent_app.bat release\AgentApp\ >nul || goto :fail
copy /Y scripts\HUONG_DAN_AGENT_APP.txt release\AgentApp\HUONG_DAN.txt >nul || goto :fail
if not "%ONLY%"=="" goto :done

:server
if not "%ONLY%"=="" if /I not "%ONLY%"=="server" goto :admin
echo === [2/3] Server ===
pushd server
REM Khong dung "clean": Server dang chay tu target\labmaster-server.jar se khoa file -> clean that bai.
call .\mvnw.cmd -B -q package -DskipTests || (popd & echo [!] Neu bao file dang bi khoa: tat Server dang chay roi chay lai. & goto :fail)
popd
if not exist release\Server mkdir release\Server
if not exist release\Server\db mkdir release\Server\db
if not exist release\Server\db\migrations mkdir release\Server\db\migrations
copy /Y server\target\labmaster-server.jar release\Server\ >nul || goto :fail
copy /Y scripts\start_server_release.bat release\Server\start_server.bat >nul || goto :fail
copy /Y scripts\setup_db_local.bat release\Server\ >nul || goto :fail
copy /Y scripts\setup_server_firewall.bat release\Server\ >nul || goto :fail
copy /Y .env.example release\Server\.env.example >nul || goto :fail
copy /Y db\init.sql release\Server\db\ >nul || goto :fail
copy /Y db\migrations\*.sql release\Server\db\migrations\ >nul || goto :fail
copy /Y scripts\HUONG_DAN_SERVER.txt release\Server\HUONG_DAN.txt >nul || goto :fail
REM .env that (mat khau, secret) KHONG bao gio chep vao goi phat hanh
if not "%ONLY%"=="" goto :done

:admin
if not "%ONLY%"=="" if /I not "%ONLY%"=="admin" goto :done
echo === [3/3] Admin App ===
pushd admin-app
if not exist node_modules call npm ci || (popd & goto :fail)
call npm run electron:build || (popd & goto :fail)
popd
if not exist release\AdminApp mkdir release\AdminApp
for /r admin-app\release %%f in (AdminApp-Setup*.exe) do copy /Y "%%f" release\AdminApp\ >nul
if not exist release\AdminApp\AdminApp-Setup.exe goto :fail
copy /Y scripts\HUONG_DAN_ADMIN.txt release\AdminApp\HUONG_DAN.txt >nul || goto :fail

:done
echo.
echo [OK] Xong. Xem thu muc "%ROOT%\release".
popd
pause
exit /b 0

:fail
echo [!] Dong goi that bai.
popd
pause
exit /b 1
