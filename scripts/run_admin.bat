@echo off
pushd "%~dp0..\admin-app"
echo === Starting Hybrid LabMaster Admin App...
npm run dev
popd
pause
