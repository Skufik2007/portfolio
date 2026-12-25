"""Компоновки окна. Компоновка получает MainWindow и расставляет виджеты модулей по слотам.
Модули от компоновки не зависят, поэтому новую компоновку можно добавить, не трогая модули."""

import importlib

LAYOUTS = {
    "workspace": "Рабочее место: навигация слева, страницы в центре, ассистент сбоку",
}


def build(name: str, window) -> None:
    if name not in LAYOUTS:
        raise ValueError(f"Неизвестная компоновка {name!r}, есть: {', '.join(LAYOUTS)}")
    importlib.import_module(f"{__name__}.{name}").build(window)
