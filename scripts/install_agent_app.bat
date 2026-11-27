@echo off
REM ==== Cai LabAgent "che do ung dung" (v1.8.2, docs/04 Muc 0b) - KHONG can quyen Administrator ====
REM Dung cho may o MANG KHAC (Tailscale): nguoi dung tu mo app bang bieu tuong, tu Thoat o khay he thong.
REM  - Chep LabAgent.exe + appsettings.json vao %LOCALAPPDATA%\Programs\HybridLabMaster
REM  - Tao bieu tuong "Hybrid LabMaster" tren Desktop va Start Menu
REM  - KHONG tu chay khi bat may (khac install_agent.bat cua phong lab)
REM Cach dung: bam dup file nay. Tuy chon: install_agent_app.bat <IP may chu>  (vd 100.73.249.82)
setlocal EnableExtensions
set "SRC=%~dp0"
if not exist "%SRC%LabAgent.exe" set "SRC=%~dp0..\release\AgentApp\"
if not exist "%SRC%LabAgent.exe" (
    echo [!] Khong tim thay LabAgent.exe canh file nay. Hay giai nen ca thu muc AgentApp roi chay lai.
    pause
    exit /b 1
)
if not exist "%SRC%appsettings.json" (
    echo [!] Thieu appsettings.json canh LabAgent.exe.
    pause
    exit /b 1
)

set "DEST=%LOCALAPPDATA%\Programs\HybridLabMaster"
tasklist /FI "IMAGENAME eq LabAgent.exe" 2>nul | find /I "LabAgent.exe" >nul
if not errorlevel 1 (
    echo [i] Dang tat LabAgent dang chay de cap nhat...
    taskkill /IM LabAgent.exe /F >nul 2>&1
    ping -n 3 127.0.0.1 >nul
)

if not exist "%DEST%" mkdir "%DEST%"
copy /Y "%SRC%LabAgent.exe" "%DEST%\" >nul || goto :fail
copy /Y "%SRC%appsettings.json" "%DEST%\" >nul || goto :fail
if exist "%SRC%uninstall_agent_app.bat" copy /Y "%SRC%uninstall_agent_app.bat" "%DEST%\" >nul

REM Bat AppMode (+ dat IP may chu neu truyen vao) trong appsettings.json da chep
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$p=Join-Path $env:LOCALAPPDATA 'Programs\HybridLabMaster\appsettings.json'; $j=Get-Content -Raw -Encoding UTF8 $p | ConvertFrom-Json;" ^
  "if(-not ($j.PSObject.Properties.Name -contains 'AppMode')){ $j | Add-Member AppMode $true } else { $j.AppMode=$true };" ^
  "if('%~1' -ne ''){ $j.ServerHost='%~1' };" ^
  "$t=$j | ConvertTo-Json; [IO.File]::WriteAllText($p,$t,(New-Object Text.UTF8Encoding($false))); Write-Host ('[OK] May chu: ' + $j.ServerHost)" || goto :fail

REM Bieu tuong tren Desktop + Start Menu
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$w=New-Object -ComObject WScript.Shell; $exe=Join-Path $env:LOCALAPPDATA 'Programs\HybridLabMaster\LabAgent.exe';" ^
  "foreach($d in @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('Programs')) ''))){" ^
  " $s=$w.CreateShortcut((Join-Path $d 'Hybrid LabMaster.lnk')); $s.TargetPath=$exe; $s.WorkingDirectory=(Split-Path $exe); $s.Description='Hybrid LabMaster - ket noi toi nguoi quan ly'; $s.Save() }" || goto :fail

echo.
echo [OK] Da cai xong. Bieu tuong "Hybrid LabMaster" da co tren Desktop va Start Menu.
echo      - Bam bieu tuong de ket noi (may hien len o phan mem cua nguoi quan ly).
echo      - Muon tat: chuot phai bieu tuong o khay he thong (goc phai duoi) - Thoat.
echo      - May o mang khac: can cai va dang nhap Tailscale truoc.
echo.
choice /C YN /M "Mo Hybrid LabMaster ngay bay gio"
if errorlevel 2 goto :end
REM Mo qua explorer de Agent khong bi gan vao cua so lenh nay (dong cua so lenh khong tat Agent)
explorer.exe "%DEST%\LabAgent.exe"
:end
endlocal
exit /b 0

:fail
echo [!] Cai dat that bai.
pause
endlocal
exit /b 1
