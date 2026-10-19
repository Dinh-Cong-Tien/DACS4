@echo off
rem Chay MOT Agent.   Dung: run-agent.bat PC-03 [server-host]
setlocal
set CODE=%~1
if "%CODE%"=="" (echo Dung: run-agent.bat PC-03 [server-host] & exit /b 1)
set HOST=%~2
if "%HOST%"=="" set HOST=127.0.0.1
set JAR=%~dp0..\..\agent\target\lcms-agent.jar
if not exist "%JAR%" (echo Chua build Agent. Chay scripts\build\build-all.bat & exit /b 1)
set AID=agent-%CODE%
if not "%LCMS_AGENT_AGENT_ID%"=="" set AID=%LCMS_AGENT_AGENT_ID%
set SEC=lcms-secret-%CODE%
if not "%LCMS_AGENT_SECRET%"=="" set SEC=%LCMS_AGENT_SECRET%
java -Dfile.encoding=UTF-8 -Dlcms.server.host=%HOST% -Dlcms.agent.device-code=%CODE% -Dlcms.agent.agent-id=%AID% -Dlcms.agent.secret=%SEC% %LCMS_AGENT_JAVA_OPTS% -jar "%JAR%"
