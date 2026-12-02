@echo off
rem Starts the API, AI scanner, admin desktop app and the Android emulator with the mobile app.
cd /d "%~dp0"
call node scripts/setup-env.mjs || goto :failed

curl -sf -o nul http://localhost:3000/health
if errorlevel 1 (
  rem The admin can only be seeded while the API is stopped.
  call pnpm seed:admin || goto :failed
  start "SOS API" cmd /k pnpm --filter @sos/api dev
)
curl -sf -o nul http://localhost:8000/health
if errorlevel 1 start "SOS Scanner" cmd /k pnpm dev:scanner

echo Waiting for the API and the scanner...
curl -sf -o nul --retry 60 --retry-delay 2 --retry-all-errors http://localhost:3000/ready || goto :failed
curl -sf -o nul --retry 150 --retry-delay 2 --retry-all-errors http://localhost:8000/health || goto :failed

curl -sf -o nul http://localhost:5174
if errorlevel 1 start "SOS Admin" cmd /k pnpm dev:desktop

call pnpm mobile:emulator || goto :failed
exit /b 0

:failed
echo.
echo Startup failed. See the message above.
pause
exit /b 1
