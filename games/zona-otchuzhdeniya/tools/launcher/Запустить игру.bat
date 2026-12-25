@echo off
rem Mertvaya Polosa: starts a tiny local web server (PowerShell) and opens the game in the browser.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
if errorlevel 1 pause
