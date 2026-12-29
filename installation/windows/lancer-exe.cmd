@echo off
rem NetCarto - lanceur de l installateur .exe.
rem IExpress extrait ce fichier et l archive dans un dossier temporaire, puis lance ce fichier.
rem Il extrait l archive a cote de lui et lance le script d installation. IExpress nettoie ensuite son dossier temporaire.
setlocal
title NetCarto - installation
set "ICI=%~dp0"
rem PowerShell 64 bits, meme si ce lanceur tourne en 32 bits : sinon l inscription irait dans la partie 32 bits du registre
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist "%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe" set "PS=%SystemRoot%\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
echo Preparation de l installation de NetCarto...
"%PS%" -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath (Join-Path $env:ICI 'netcarto.zip') -DestinationPath (Join-Path $env:ICI 'x') -Force"
if errorlevel 1 goto echec
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%ICI%x\programme\installation\windows\installer.ps1" %NETCARTO_INSTALLATEUR_OPTIONS%
set "CODE=%ERRORLEVEL%"
if not defined NETCARTO_INSTALLATEUR_SILENCIEUX (
  echo.
  pause
)
exit /b %CODE%
:echec
echo L archive n a pas pu etre extraite. Rien n a ete installe.
if not defined NETCARTO_INSTALLATEUR_SILENCIEUX pause
exit /b 1
