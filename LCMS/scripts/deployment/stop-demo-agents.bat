@echo off
rem Dung Agent demo.  stop-demo-agents.bat        -> dung ca 5
rem                   stop-demo-agents.bat PC-04  -> chi dung PC-04
if "%~1"=="" (
  for %%I in (1 2 3 4 5) do taskkill /F /T /FI "WINDOWTITLE eq LCMS-AGENT-PC-0%%I*" >nul 2>&1
) else (
  taskkill /F /T /FI "WINDOWTITLE eq LCMS-AGENT-%~1*" >nul 2>&1
)
echo Xong.
