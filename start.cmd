@echo off
rem Double-click to start Pickel Art. Close the window or press Ctrl+C to stop it.
title Pickel Art
cd /d "%~dp0"

call npm install --no-audit --no-fund || (pause & exit /b 1)

echo.
echo iPad address, if Tailscale is set up:
tailscale serve status 2>nul || echo   not set up yet, see docs\guide.md
echo.

call npm start || pause
