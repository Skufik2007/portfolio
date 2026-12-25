@echo off
chcp 65001 >nul
title Варианты Mk1 — сервер превью
cd /d "%~dp0"

echo.
echo Галерея откроется по адресу: http://localhost:3017
echo Чтобы закрыть сервер, закройте это окно.
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3017"
call npm run dev -- --host localhost --port 3017
pause
