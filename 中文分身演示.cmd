@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0windows\Start-CosmoSelf.ps1" -DemoLanguage zh
if errorlevel 1 pause
