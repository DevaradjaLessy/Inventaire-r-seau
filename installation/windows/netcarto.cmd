@echo off
rem Commande d exploitation de NetCarto : netcarto etat, demarrer, arreter, journal, compte, sauvegarde...
setlocal
rem PowerShell 64 bits, meme si ce fichier est lance par un programme 32 bits
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "PS=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0installation\windows\netcarto.ps1" %*
exit /b %errorlevel%
