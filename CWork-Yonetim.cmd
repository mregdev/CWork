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

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\windows-vds\build-manager.ps1" -Launch
set "CWORK53_EXIT=%errorlevel%"
if not "%CWORK53_EXIT%"=="0" pause
exit /b %CWORK53_EXIT%
