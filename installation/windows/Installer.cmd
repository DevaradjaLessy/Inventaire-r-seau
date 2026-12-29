@echo off
rem NetCarto - installation sous Windows. Double-cliquez sur ce fichier.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0programme\installation\windows\installer.ps1" %*
echo.
pause
