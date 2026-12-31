@echo off
rem NetCarto - desinstallation. Les donnees sont gardees, sauf avec l option -Tout.
setlocal
rem PowerShell 64 bits, meme si ce fichier est lance par un programme 32 bits
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "PS=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0programme\installation\windows\desinstaller.ps1" %*
echo.
pause
