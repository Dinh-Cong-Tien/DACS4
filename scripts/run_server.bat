@echo off
setlocal
REM Chay Central Server ngay tai thu muc goc cua project (KHONG tao o dia ao subst).
REM Phai chay tu thu muc server\ de Spring doc duoc ..\.env (spring.config.import)
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
if not exist "%ROOT%\.env" (
    echo [!] Thieu file .env o thu muc goc. Chay: copy .env.example .env
    pause
    exit /b 1
)

REM Duong dan co dau tieng Viet (vd "D:\Du lieu o C\Nam 3") lam "mvnw spring-boot:run" loi
REM ClassNotFoundException (file argfile cua classpath bi sai ma hoa). "mvnw package" va
REM "java -jar" thi KHONG bi loi nay -> dong goi JAR roi chay JAR, khong can subst.
pushd "%ROOT%\server"

if /I "%~1"=="--no-build" goto :run
echo === Dong goi Server (bo qua test) ...
call .\mvnw.cmd -q -B package -DskipTests
if errorlevel 1 (
    echo [!] Dong goi that bai.
    popd
    pause
    exit /b 1
)

:run
if not exist target\labmaster-server.jar (
    echo [!] Chua co target\labmaster-server.jar. Chay lai khong kem --no-build.
    popd
    pause
    exit /b 1
)
echo === Starting Central Server tai %CD% ...
java -jar target\labmaster-server.jar

popd
pause
