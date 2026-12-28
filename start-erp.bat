@echo off
title Rayaan ERP Server
cd /d "%~dp0"
if not exist "artifacts\api-server\dist\index.mjs" (
  echo Building Rayaan ERP for first run...
  call pnpm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Starting Rayaan ERP on http://localhost:8080 ...
call pnpm run start
pause
