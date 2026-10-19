@echo off
rem Chay Central Server. Cau hinh DB qua bien moi truong LCMS_DB_URL / LCMS_DB_USER / LCMS_DB_PASSWORD
set JAR=%~dp0..\..\backend\target\lcms-server.jar
if not exist "%JAR%" (echo Chua build. Chay scripts\build\build-all.bat & exit /b 1)
java -Dfile.encoding=UTF-8 -jar "%JAR%"
