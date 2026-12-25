@echo off
rem Mertvaya Polosa: play the latest version from this folder (dev server, saves in .\saves).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\play.ps1"
if errorlevel 1 pause
