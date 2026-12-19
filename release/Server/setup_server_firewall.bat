@echo off
REM ==== Mo cong cho Central Server (CHAY BANG QUYEN ADMINISTRATOR) - docs/07 Muc 5 ====
net session >nul 2>&1
if errorlevel 1 (
    echo [!] Hay chuot phai - "Run as administrator".
    pause
    exit /b 1
)
netsh advfirewall firewall delete rule name="LabMaster TCP 8888" >nul 2>&1
netsh advfirewall firewall delete rule name="LabMaster HTTP 8080" >nul 2>&1
netsh advfirewall firewall delete rule name="LabMaster Discovery UDP 8889" >nul 2>&1
netsh advfirewall firewall delete rule name="WireGuard UDP 51820" >nul 2>&1
netsh advfirewall firewall add rule name="LabMaster TCP 8888" dir=in action=allow protocol=TCP localport=8888
netsh advfirewall firewall add rule name="LabMaster HTTP 8080" dir=in action=allow protocol=TCP localport=8080
REM v1.3: Agent tu tim Server bang UDP broadcast cong 8889 (docs/01 Muc 8)
netsh advfirewall firewall add rule name="LabMaster Discovery UDP 8889" dir=in action=allow protocol=UDP localport=8889
netsh advfirewall firewall add rule name="WireGuard UDP 51820" dir=in action=allow protocol=UDP localport=51820
echo [OK] Da mo TCP 8888 (Agent), TCP 8080 (Admin App) va UDP 8889 (Agent tu tim Server).
echo Luu y: dat mang Windows la "Private" (profile Public chan nhieu ket noi den).
pause
