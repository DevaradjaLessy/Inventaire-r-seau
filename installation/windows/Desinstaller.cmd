@echo off
rem NetCarto - desinstallation. Les donnees sont gardees, sauf avec l option -Tout.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0programme\installation\windows\desinstaller.ps1" %*
echo.
pause
