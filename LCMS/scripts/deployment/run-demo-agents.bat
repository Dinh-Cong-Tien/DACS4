@echo off
rem Chay 5 Agent demo PC-01..PC-05 tren CUNG MOT may (cua so nho, so lieu gia lap).
rem   run-demo-agents.bat [server-host]
setlocal
set HOST=%~1
if "%HOST%"=="" set HOST=127.0.0.1
set JAR=%~dp0..\..\agent\target\lcms-agent.jar
if not exist "%JAR%" (echo Chua build Agent. Chay scripts\build\build-all.bat & exit /b 1)
for %%I in (1 2 3 4 5) do (
  start "LCMS-AGENT-PC-0%%I" /min java -Dfile.encoding=UTF-8 -Dlcms.server.host=%HOST% -Dlcms.agent.device-code=PC-0%%I -Dlcms.agent.agent-id=agent-PC-0%%I -Dlcms.agent.secret=lcms-secret-PC-0%%I -Dlcms.ui.mode=window -Dlcms.simulate.metrics=true -jar "%JAR%"
)
echo Da chay 5 Agent (cua so console thu nho).
