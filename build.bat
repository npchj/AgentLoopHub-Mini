@echo off
cd /d "%~dp0"
echo === npm run package ===
call npm run package
echo.
echo === npm run make ===
call npm run make
echo.
echo === Done ===
echo EXE: out\AgentLoopHub Mini-win32-x64\AgentLoopHub Mini.exe
echo Setup: out\make\squirrel.windows\x64\AgentLoopHub Mini-0.1.0 Setup.exe
pause
