@echo off
rem Build backend (jar), agent (jar) va frontend (dist). Can JDK 17+, Maven 3.9+, Node 18+.
setlocal
set ROOT=%~dp0..\..
echo == Backend ==
pushd "%ROOT%\backend" && call mvn -B -q -DskipTests package || (popd & exit /b 1)
popd
echo == Agent ==
pushd "%ROOT%\agent" && call mvn -B -q -DskipTests package || (popd & exit /b 1)
popd
echo == Frontend ==
pushd "%ROOT%\frontend" && call npm install --no-audit --no-fund && call npm run build || (popd & exit /b 1)
popd
echo Hoan tat.
