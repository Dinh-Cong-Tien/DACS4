@echo off
REM ==== Cai dat LabAgent cho may tram phong lab (CHAY BANG QUYEN ADMINISTRATOR) ====
REM Tim LabAgent.exe + appsettings.json o: thu muc chua script, hoac release\Agent (sau build_release.bat).
setlocal
net session >nul 2>&1
if errorlevel 1 (
    echo [!] Hay chuot phai - "Run as administrator".
    pause
    exit /b 1
)

set "SRC=%~dp0"
if not exist "%SRC%LabAgent.exe" set "SRC=%~dp0..\release\Agent\"
if not exist "%SRC%LabAgent.exe" (
    echo [!] Khong tim thay LabAgent.exe. Chay scripts\build_release.bat truoc, hoac dat script canh LabAgent.exe.
    pause
    exit /b 1
)
if not exist "%SRC%appsettings.json" (
    echo [!] Thieu appsettings.json canh LabAgent.exe ^(SecretToken, RoomId^) - Agent se bi Server tu choi.
    pause
    exit /b 1
)

set "DEST=C:\Program Files\HybridLabMaster\Agent"
echo Dung Agent cu (neu dang chay)...
taskkill /IM LabAgent.exe /F >nul 2>&1

echo Copy vao "%DEST%"...
if not exist "%DEST%" mkdir "%DEST%"
copy /Y "%SRC%LabAgent.exe" "%DEST%\" >nul || goto :fail
REM Giu appsettings.json da chinh (RoomId, ServerHost neu dat IP co dinh) neu cai de len ban cu
if not exist "%DEST%\appsettings.json" copy /Y "%SRC%appsettings.json" "%DEST%\" >nul || goto :fail

echo Mo tuong lua UDP 5005 (nhan bai giang Multicast)...
netsh advfirewall firewall delete rule name="LabMaster Multicast 5005" >nul 2>&1
netsh advfirewall firewall add rule name="LabMaster Multicast 5005" dir=in action=allow protocol=UDP localport=5005 >nul || goto :fail

echo Mo tuong lua UDP vao cho LabAgent.exe tu mang LAN (phan hoi do tim may chu UDP 8889)...
REM Phan hoi discovery la unicast tra ve cong tam; tuong lua Windows chi cho qua phan hoi broadcast trong 3 giay
REM va chinh sach nhom co the tat tinh nang nay -> rule theo chuong trinh, gioi han remoteip=localsubnet.
netsh advfirewall firewall delete rule name="LabMaster Agent UDP" >nul 2>&1
netsh advfirewall firewall add rule name="LabMaster Agent UDP" dir=in action=allow program="%DEST%\LabAgent.exe" protocol=UDP remoteip=localsubnet >nul || goto :fail

echo Tu khoi dong cho MOI tai khoan dang nhap (HKLM Run)...
reg add "HKLM\Software\Microsoft\Windows\CurrentVersion\Run" /v HybridLabMasterAgent /t REG_SZ /d "\"%DEST%\LabAgent.exe\"" /f >nul || goto :fail

echo Tat Fast User Switching (tranh phien thu 2 khong co Agent)...
reg add "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System" /v HideFastUserSwitching /t REG_DWORD /d 1 /f >nul || goto :fail

echo.
echo [OK] Da cai dat. Kiem tra "%DEST%\appsettings.json": RoomId = ma phong may.
echo      ServerHost = "auto" (mac dinh): Agent tu do tim may chu trong LAN qua UDP 8889,
echo      KHONG can sua IP. Chi dat IP may chu neu mang chan broadcast (khac subnet/VLAN).
echo      Ban cai de len ban cu giu appsettings.json cu - doi ServerHost thanh "auto" neu muon.
echo      Mat ket noi may chu qua 15 giay: Agent tu mo khoa man hinh (Fail-safe).
echo      Agent se tu chay o lan dang nhap tiep theo (moi tai khoan).
pause
exit /b 0

:fail
echo [!] Cai dat that bai.
pause
exit /b 1
