@echo off
rem Kich ban demo PC04 bi ngat mang -> Offline -> ket noi lai -> Online.
call "%~dp0stop-demo-agents.bat" PC-04
echo PC-04 da ngat. Cho Dashboard hien Offline, sau do nhan phim bat ky de PC-04 ket noi lai...
pause >nul
set HOST=%~1
if "%HOST%"=="" set HOST=127.0.0.1
start "LCMS-AGENT-PC-04" /min java -Dfile.encoding=UTF-8 -Dlcms.server.host=%HOST% -Dlcms.agent.device-code=PC-04 -Dlcms.agent.agent-id=agent-PC-04 -Dlcms.agent.secret=lcms-secret-PC-04 -Dlcms.ui.mode=window -Dlcms.simulate.metrics=true -jar "%~dp0..\..\agent\target\lcms-agent.jar"
echo PC-04 da chay lai.
