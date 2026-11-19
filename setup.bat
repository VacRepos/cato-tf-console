@echo off
cd /d "%~dp0"
echo.
echo  Cato TF Console - setup
echo  -----------------------
where node >nul 2>nul || (echo  Node.js 20 or newer is required. Install it from https://nodejs.org and run setup.bat again. & pause & exit /b 1)
node -e "process.exit(+process.versions.node.split('.')[0] < 20 ? 1 : 0)" || (echo  Node.js 20 or newer is required. You have: & node --version & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
if errorlevel 1 (echo. & echo  Setup failed. See the message above. & pause & exit /b 1)
echo.
echo  Setup complete. Run start.bat to open the console.
pause
