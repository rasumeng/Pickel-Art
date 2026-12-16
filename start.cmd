@echo off
rem Double-click to start Pickel Art. Close the window or press Ctrl+C to stop it.
title Pickel Art
cd /d "%~dp0"

call npm install --no-audit --no-fund || (pause & exit /b 1)

rem QR code for the iPad, in this window. Opened by hand, it also pops up
rem in a browser window. Started by autostart.cmd at sign-in, it doesn't.
if /i "%~1"=="--autostart" (node scripts\ipad-qr.mjs) else (node scripts\ipad-qr.mjs --popup)

call npm start || pause
