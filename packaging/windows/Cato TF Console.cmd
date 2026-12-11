@echo off
title Cato TF Console
cd /d "%~dp0"
"%~dp0runtime\node.exe" "%~dp0server\run.js"
if errorlevel 1 pause
