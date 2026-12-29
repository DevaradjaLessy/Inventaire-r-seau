@echo off
rem NetCarto - essai sans installation : rien n est installe, aucun droit d administrateur n est demande.
title NetCarto - essai sans installation
"%~dp0programme\noeud\node.exe" "%~dp0programme\installation\windows\essai.js" %*
if errorlevel 1 pause
