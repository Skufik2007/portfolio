@echo off
title FitPlanner
set "APP=%~dp0"
if not exist "%APP%app.py" set "APP=%~dp0program\"
if not exist "%APP%app.py" (
    echo Не найден файл app.py. Запускайте батник из папки курсовой,
    echo предварительно распаковав архив.
    pause
    exit /b 1
)
cd /d "%APP%"
set PYTHONDONTWRITEBYTECODE=1

set "PY=py"
where py >nul 2>nul || set "PY=python"
%PY% --version >nul 2>nul
if errorlevel 1 (
    echo Не найден Python. Установите его с сайта python.org
    pause
    exit /b 1
)

echo Запуск программы, подождите несколько секунд...
echo Не закрывайте это окно, пока работаете с программой.
%PY% app.py %*
if errorlevel 1 (
    echo.
    echo Программа завершилась с ошибкой, текст ошибки показан выше.
    echo Нужны SWI-Prolog с сайта swi-prolog.org и библиотеки Python:
    echo py -m pip install pyswip scikit-learn pandas matplotlib owlready2 networkx
    pause
    exit /b 1
)