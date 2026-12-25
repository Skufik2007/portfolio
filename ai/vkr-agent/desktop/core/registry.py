"""Поиск модулей: каждый подпакет desktop/modules с функцией create_module() становится модулем."""

import importlib
import logging
import pkgutil

from .module import AppModule

log = logging.getLogger(__name__)


def discover(package: str = "desktop.modules", enabled: list[str] | None = None) -> tuple[list[AppModule], list[str]]:
    """Возвращает модули (по order) и список ошибок загрузки. Сломанный модуль не роняет приложение."""
    pkg = importlib.import_module(package)
    modules: list[AppModule] = []
    errors: list[str] = []
    for info in pkgutil.iter_modules(pkg.__path__):
        try:
            mod = importlib.import_module(f"{package}.{info.name}")
            factory = getattr(mod, "create_module", None)
            if factory is None:
                continue
            module = factory()
        except Exception as exc:
            log.exception("Модуль %s не загружен", info.name)
            errors.append(f"{info.name}: {exc}")
            continue
        if enabled is None or module.id in enabled:
            modules.append(module)
    if enabled is not None:
        modules.sort(key=lambda m: enabled.index(m.id))
    else:
        modules.sort(key=lambda m: m.order)
    return modules, errors
