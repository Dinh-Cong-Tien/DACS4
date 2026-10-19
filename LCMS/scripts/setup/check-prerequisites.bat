@echo off
for %%C in (java mvn node npm psql) do (
  where %%C >nul 2>&1 && (echo [OK]    %%C) || (echo [THIEU] %%C)
)
where docker >nul 2>&1 && (echo [OK]    docker - tuy chon) || (echo [bo qua] docker - tuy chon)
