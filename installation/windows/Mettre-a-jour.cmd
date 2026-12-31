@echo off
rem NetCarto - mise a jour d une installation existante. Double-cliquez sur ce fichier.
setlocal
rem PowerShell 64 bits, meme si ce fichier est lance par un programme 32 bits
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "PS=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0programme\installation\windows\installer.ps1" -MiseAJour %*
echo.
pause
