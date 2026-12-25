"""Какую 1С использует прототип: заглушку fake_1c или настоящую базу через COM.

Настройки в prototype/onec.json (если файла нет, работает заглушка):
    {"backend": "com", "connection": "File=\"D:\\В\\1c\\autoservice_base\";Usr=\"Администратор\";"}
Переменная окружения ONEC_BACKEND=stub|com переопределяет файл (тесты всегда идут на заглушке).
"""

import json
import os
from pathlib import Path

PATH = Path(__file__).resolve().parent / "onec.json"


def load() -> dict:
    data = json.loads(PATH.read_text(encoding="utf-8")) if PATH.exists() else {}
    backend = os.environ.get("ONEC_BACKEND") or data.get("backend") or "stub"
    return {**data, "backend": backend}


def backend_module():
    """Модуль с функциями 1С (одинаковый набор у fake_1c и com_1c)."""
    if load()["backend"] == "com":
        import com_1c

        return com_1c
    import fake_1c

    return fake_1c
