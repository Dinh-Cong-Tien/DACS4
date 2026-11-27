@echo off
REM ==== Go LabAgent "che do ung dung" (cai bang install_agent_app.bat) - KHONG can quyen Administrator ====
setlocal
set "DEST=%LOCALAPPDATA%\Programs\HybridLabMaster"
taskkill /IM LabAgent.exe /F >nul 2>&1
ping -n 3 127.0.0.1 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "foreach($d in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))){ Remove-Item -LiteralPath (Join-Path $d 'Hybrid LabMaster.lnk') -ErrorAction SilentlyContinue }"
REM Xoa file chuong trinh (giu lai log trong %LOCALAPPDATA%\HybridLabMaster\logs)
if exist "%DEST%\LabAgent.exe" del /F /Q "%DEST%\LabAgent.exe"
if exist "%DEST%\appsettings.json" del /F /Q "%DEST%\appsettings.json"
echo [OK] Da go Hybrid LabMaster (che do ung dung).
pause
endlocal
