@echo off
rem Double-click to make Pickel Art start by itself when you sign in to Windows.
rem Double-click again to turn that off.
rem
rem How it works: it puts a shortcut to start.cmd in your Startup folder
rem (Win+R, shell:startup). Windows runs everything in that folder at sign-in.
rem You can also switch it off in Task Manager > Startup apps.
setlocal
cd /d "%~dp0"
set "LINK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Pickel Art.lnk"

if exist "%LINK%" (
  choice /m "Pickel Art already starts when you sign in. Turn that off"
  if errorlevel 2 exit /b 0
  del "%LINK%" && echo Done. Pickel Art won't start by itself any more.
  pause
  exit /b 0
)

rem WindowStyle 7 = minimized, so the server window waits in the taskbar.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LINK);" ^
  "$s.TargetPath = '%~dp0start.cmd';" ^
  "$s.WorkingDirectory = '%~dp0';" ^
  "$s.WindowStyle = 7;" ^
  "$s.Description = 'Start the Pickel Art studio server';" ^
  "$s.Save()" || (echo Couldn't create the shortcut. & pause & exit /b 1)

echo Done. Pickel Art will start, minimized, every time you sign in to Windows.
echo Run this again to turn it off.
pause
