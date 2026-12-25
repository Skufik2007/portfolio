@echo off
chcp 65001 >nul
if "%~1"=="" (
  echo Перетащите файл реестра СДЭК на этот значок.
  pause
  exit /b
)
py -3 "%~dp0otchet.py" %*
pause
