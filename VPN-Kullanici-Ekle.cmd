@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\windows-vds\vpn-add-user.ps1"
pause
