@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0windows\Start-CosmoSelf.ps1" -ChooseVault
if errorlevel 1 pause
