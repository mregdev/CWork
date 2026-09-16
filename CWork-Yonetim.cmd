@echo off
setlocal
chcp 65001 >nul
title CWork 53 VDS Yonetimi

fltmc >nul 2>&1
if errorlevel 1 (
  set "CWORK53_MANAGER=%~f0"
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath $env:CWORK53_MANAGER -Verb RunAs"
  exit /b
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "%~dp0deploy\windows-vds\manager-ui-launcher.ps1"
exit /b %errorlevel%
