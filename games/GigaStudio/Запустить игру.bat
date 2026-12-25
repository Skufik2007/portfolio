@echo off
chcp 65001 >nul
title Стальной Рубеж - сервер
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Не найден Node.js. Установите его с https://nodejs.org и запустите снова.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Первый запуск: ставлю зависимости, это займёт пару минут...
  call npm ci
  if errorlevel 1 (
    echo Не удалось установить зависимости.
    pause
    exit /b 1
  )
)

echo.
echo Игра откроется в браузере: http://localhost:3000
echo Чтобы остановить сервер, закройте это окно.
echo.
start "" cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:3000"
call npm run dev
pause
