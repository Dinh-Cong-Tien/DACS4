@echo off
REM Cach dung: run_mock_agent.bat [so_may] [ip_server]   (mac dinh 5 may, 127.0.0.1)
set COUNT=%1
if "%COUNT%"=="" set COUNT=5
set SERVER=%2
if "%SERVER%"=="" set SERVER=127.0.0.1
pushd "%~dp0..\tools\mock-agent"
echo Spawning %COUNT% Mock Agents to %SERVER%:8888 ...
python mock_agent.py --count %COUNT% --server %SERVER% --port 8888
popd
pause
