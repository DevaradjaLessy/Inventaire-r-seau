@echo off
rem NetCarto - mise a jour d une installation existante. Double-cliquez sur ce fichier.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0programme\installation\windows\installer.ps1" -MiseAJour %*
echo.
pause
