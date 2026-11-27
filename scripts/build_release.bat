@echo off
REM ==== Dong goi ca 3 thanh phan vao thu muc release\ (Task 6.1) ====
REM   release\Agent\    LabAgent.exe (self-contained, khong can cai .NET) + appsettings.json + install/uninstall
REM   release\Server\   labmaster-server.jar
REM   release\AdminApp\ AdminApp-Setup.exe
REM Can: .NET 8 SDK (dotnet), JDK 17+, Node.js 18+.
setlocal
pushd "%~dp0.."
set "ROOT=%CD%"
if not exist release mkdir release

echo === [1/3] Agent ===
dotnet publish agent\LabAgent\LabAgent.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o release\Agent || goto :fail
copy /Y scripts\install_agent.bat release\Agent\ >nul
copy /Y scripts\uninstall_agent.bat release\Agent\ >nul
REM v1.4: kiem tra duong mang toi Server khi chay khac mang (docs/09 Muc 6)
copy /Y scripts\check_connection.bat release\Agent\ >nul
copy /Y scripts\check_connection.ps1 release\Agent\ >nul

REM v1.8.2 che do ung dung (docs/04 Muc 0b): may o MANG KHAC tu mo bang bieu tuong / tu Thoat, cai khong can Administrator.
REM appsettings lay tu scripts\agentapp.appsettings.json (ServerHost = IP Tailscale may chu, AppMode = true).
dotnet publish agent\LabAgent\LabAgent.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=none -o release\AgentApp || goto :fail
copy /Y scripts\agentapp.appsettings.json release\AgentApp\appsettings.json >nul || goto :fail
copy /Y scripts\install_agent_app.bat release\AgentApp\ >nul
copy /Y scripts\uninstall_agent_app.bat release\AgentApp\ >nul

echo === [2/3] Server ===
pushd server
call mvnw.cmd -B clean package -DskipTests || (popd & goto :fail)
popd
if not exist release\Server mkdir release\Server
copy /Y server\target\labmaster-server.jar release\Server\ >nul || goto :fail

echo === [3/3] Admin App ===
pushd admin-app
if not exist node_modules call npm ci || (popd & goto :fail)
call npm run electron:build || (popd & goto :fail)
popd
if not exist release\AdminApp mkdir release\AdminApp
for /r admin-app\release %%f in (AdminApp-Setup*.exe) do copy /Y "%%f" release\AdminApp\ >nul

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
