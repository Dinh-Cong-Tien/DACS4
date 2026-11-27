@echo off
REM ==== Chay LabAgent tren MAY SINH VIEN (khong can cai dat) ====
REM Cach dung:  scripts\run_agent.bat [--server <ip>[:port]] [--room <id>]
REM   Khong tham so  -> Agent tu do tim may chu trong mang LAN (UDP 8889, ServerHost "auto").
REM   --server ip    -> bo qua do tim, ket noi thang toi ip (cong mac dinh 8888). Chi IPv4 / ten may.
REM   --room id      -> ma phong (ghi de RoomId trong appsettings.json).
REM Thu tu tim .NET 8 SDK: PATH -> %ProgramFiles%\dotnet -> %TEMP%\dn8 (ban portable).
REM Khong co SDK, hoac build loi (vd. may lab khong co Internet de restore NuGet), nhung co
REM release\Agent\LabAgent.exe (ban self-contained) -> chay ban do.
REM Bien moi truong:
REM   LABMASTER_NO_PROMPT=1  khong hoi xac nhan, khong dung man hinh (pause) - dung cho chay tu dong.
REM   LABMASTER_DRYRUN=1     chi tim dotnet + build, in lenh se chay, KHONG khoi dong Agent.
REM Ma thoat: 0 = da khoi dong (hoac DRYRUN ok), 1 = loi / da huy.
setlocal EnableExtensions DisableDelayedExpansion
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "PROJ=%ROOT%\agent\LabAgent\LabAgent.csproj"
set "BUILT_EXE=%ROOT%\agent\LabAgent\bin\Release\net8.0-windows\LabAgent.exe"
set "RELEASE_EXE=%ROOT%\release\Agent\LabAgent.exe"
set "EXE="

echo ============================================================================
echo  CANH BAO - HYBRID LABMASTER AGENT
echo  May tinh nay se CHIU SU DIEU KHIEN cua giao vien qua mang LAN:
echo    - KHOA MAN HINH, TAT MAY / KHOI DONG LAI, mo che do THI (Kiosk, chan
echo      Alt+Tab / phim Windows), xem va dieu khien man hinh tu xa, tat tien trinh.
echo  An toan: neu mat ket noi may chu qua 15 giay, Agent TU MO KHOA man hinh
echo  va tra lai ban phim (Fail-safe).
echo  Agent chay an duoi khay he thong (goc phai duoi man hinh).
echo  De tat: chuot phai bieu tuong Hybrid LabMaster o khay - Thoat Hybrid LabMaster.
echo ============================================================================

REM Agent chi cho phep 1 ban (Mutex Global) - ban thu hai se tu thoat im lang, nen bao truoc.
tasklist /FI "IMAGENAME eq LabAgent.exe" 2>nul | find /I "LabAgent.exe" >nul
if errorlevel 1 goto :not_running
if "%LABMASTER_DRYRUN%"=="1" (
    echo [i] LabAgent.exe dang chay tren may nay - DRYRUN van tiep tuc kiem tra.
    goto :find_dotnet
)
echo [!] LabAgent.exe dang chay tren may nay. Dung no truoc khi chay lai.
goto :end_fail

:not_running
if "%LABMASTER_DRYRUN%"=="1" goto :find_dotnet
if "%LABMASTER_NO_PROMPT%"=="1" goto :find_dotnet
choice /C YN /N /M "Tiep tuc chay Agent tren may nay? [Y/N] "
REM Chi chap nhan Y (errorlevel 1). N = 2, Ctrl+C / loi = 0 hoac 255 -> huy.
if not "%ERRORLEVEL%"=="1" (
    echo Da huy.
    exit /b 1
)

:find_dotnet
set "DOTNET="
for /f "delims=" %%D in ('where dotnet 2^>nul') do (
    if not defined DOTNET call :try_dotnet "%%~fD"
)
if not defined DOTNET if exist "%ProgramFiles%\dotnet\dotnet.exe" call :try_dotnet "%ProgramFiles%\dotnet\dotnet.exe"
if not defined DOTNET if exist "%TEMP%\dn8\dotnet.exe" call :try_dotnet "%TEMP%\dn8\dotnet.exe"

if not defined DOTNET goto :use_release

for %%I in ("%DOTNET%") do set "DOTNET_ROOT=%%~dpI"
set "DOTNET_ROOT=%DOTNET_ROOT:~0,-1%"
set "DOTNET_CLI_TELEMETRY_OPTOUT=1"
set "DOTNET_NOLOGO=1"
echo Dung .NET SDK: "%DOTNET%"
echo Build agent\LabAgent (Release)...
"%DOTNET%" build "%PROJ%" -c Release -nologo -v q
if errorlevel 1 (
    echo [!] Build that bai - xem loi o tren.
    goto :use_release
)
if not exist "%BUILT_EXE%" (
    echo [!] Khong thay "%BUILT_EXE%" sau khi build.
    goto :use_release
)
set "EXE=%BUILT_EXE%"
goto :launch

:use_release
if exist "%RELEASE_EXE%" (
    echo [i] Dung ban dong goi san "%RELEASE_EXE%".
    set "EXE=%RELEASE_EXE%"
    goto :launch
)
if defined DOTNET goto :end_fail
echo [!] Khong tim thay .NET 8 SDK va khong co release\Agent\LabAgent.exe.
echo     Cai .NET 8 SDK (x64): https://dotnet.microsoft.com/download/dotnet/8.0
echo       hoac: winget install Microsoft.DotNet.SDK.8
echo     Hoac tren may co SDK chay scripts\build_release.bat roi copy thu muc release\Agent.
goto :end_fail

:launch
echo Khoi dong: "%EXE%" --app-mode %*
if "%LABMASTER_DRYRUN%"=="1" (
    echo [DRYRUN] Khong khoi dong Agent.
    exit /b 0
)
REM appsettings.json nam canh LabAgent.exe. Agent la ung dung an (icon o khay he thong).
REM "start" tach tien trinh: cua so cmd dong duoc ma Agent van chay.
REM v1.8.6: --app-mode = khay he thong co muc "Thoat" (docs/04 Muc 0b); ban cai phong lab khong co.
start "" "%EXE%" --app-mode %*
if errorlevel 1 (
    echo [!] Khong khoi dong duoc "%EXE%".
    goto :end_fail
)
echo [OK] Agent da chay ngam. Xem trang thai: icon Hybrid LabMaster o khay he thong.
echo      Log: %LOCALAPPDATA%\HybridLabMaster\logs
echo ============================================================================
echo  [OK] Agent dang hoat dong va ket noi voi Server!
echo.
echo  * DE TAT AGENT: chuot phai bieu tuong Hybrid LabMaster o khay he thong - Thoat,
echo    hoac BAM NUT [X] DONG CUA SO CMD NAY / nhan phim bat ky.
echo  * Khi dong cua so, Agent se TU DONG TAT va chuyen trang thai sang OFFLINE!
echo ============================================================================
if not "%LABMASTER_NO_PROMPT%"=="1" (
    pause >nul
    taskkill /F /IM LabAgent.exe >nul 2>&1
)
exit /b 0

:try_dotnet
REM Chi chap nhan dotnet co SDK 8 tro len (ban chi co runtime khong build duoc).
"%~1" --list-sdks 2>nul | findstr /R /C:"^[89]\." /C:"^[1-9][0-9]\." >nul
if not errorlevel 1 set "DOTNET=%~1"
exit /b 0

:end_fail
if "%LABMASTER_DRYRUN%"=="1" exit /b 1
if "%LABMASTER_NO_PROMPT%"=="1" exit /b 1
pause
exit /b 1
