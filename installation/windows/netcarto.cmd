@echo off
rem Commande d exploitation de NetCarto : netcarto etat, demarrer, arreter, journal, compte, sauvegarde...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0installation\windows\netcarto.ps1" %*
exit /b %errorlevel%
