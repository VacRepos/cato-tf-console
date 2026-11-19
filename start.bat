@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo  Node.js 20 or newer is required. Install it from https://nodejs.org and run start.bat again. & pause & exit /b 1)
node -e "process.exit(+process.versions.node.split('.')[0] < 20 ? 1 : 0)" || (echo  Node.js 20 or newer is required. You have: & node --version & pause & exit /b 1)
if not exist "%~dp0bin\terraform.exe" echo  Note: Terraform is not in bin\ yet. Read mode works now; run setup.bat once for Write mode.
node "%~dp0server\index.js"
pause
