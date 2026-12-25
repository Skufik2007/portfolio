"""Реестр подключений «единого окна» (prototype/connections.json).

Из реестра берутся маршруты маршрутизатора (описание каждой системы), MCP-сервер подключённой системы
и ответ для систем, которые ещё не подключены. Новая система добавляется записью в реестре,
а не правкой router.py и agent_core.py. Путь к реестру можно переопределить переменной CONNECTIONS.
"""

import json
import os
import sys
from pathlib import Path

from mcp import StdioServerParameters

HERE = Path(__file__).resolve().parent
PATH = Path(os.environ.get("CONNECTIONS") or HERE / "connections.json")
OTHER = "other"


def load(path: Path = PATH) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    ids = [c["id"] for c in data["подключения"]]
    if len(set(ids)) != len(ids) or OTHER in ids:
        raise ValueError(f"В реестре подключений повторяются id или занят id «{OTHER}»: {ids}")
    return data


def connections(data: dict | None = None) -> list[dict]:
    return (data or load())["подключения"]


def set_field(conn_id: str, key: str, value, path: Path | None = None) -> None:
    """Поменять одно поле подключения в реестре (например «полный_доступ»); запись через временный файл."""
    path = Path(os.environ.get("CONNECTIONS") or PATH) if path is None else path
    data = load(path)
    conn = get(conn_id, data)
    if conn is None:
        raise KeyError(f"Нет подключения {conn_id}")
    conn[key] = value
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def get(conn_id: str, data: dict | None = None) -> dict | None:
    return next((c for c in connections(data) if c["id"] == conn_id), None)


def routes(data: dict | None = None) -> dict[str, str]:
    """Маршруты для маршрутизатора: id системы -> описание, в конце «прочее»."""
    data = data or load()
    return {**{c["id"]: c["маршрут"] for c in data["подключения"]}, OTHER: data["прочее"]["маршрут"]}


def is_connected(conn_id: str, data: dict | None = None) -> bool:
    conn = get(conn_id, data)
    return bool(conn and conn.get("включено") and conn.get("сервер"))


def not_connected_answers(data: dict | None = None) -> dict[str, str]:
    """Ответ пользователю для систем без подключения и для «прочего»."""
    data = data or load()
    answers = {c["id"]: c.get("не_подключено") or f"Запрос относится к системе «{c['название']}». "
               "Эта система пока не подключена к прототипу."
               for c in data["подключения"] if not is_connected(c["id"], data)}
    return {**answers, OTHER: data["прочее"]["ответ"]}


def server_params(conn_id: str, data: dict | None = None) -> StdioServerParameters:
    """Параметры запуска MCP-сервера подключения (дочерний процесс, транспорт stdio)."""
    conn = get(conn_id, data)
    if conn is None or not is_connected(conn_id, data):
        raise KeyError(f"Подключение «{conn_id}» не найдено или выключено")
    # MCP SDK передаёт дочернему процессу только «безопасные» переменные окружения; настройки серверов
    # (заглушка вместо COM, роль, папка документов) передаются явно, иначе сервер их не увидит
    env = {k: os.environ[k] for k in SERVER_ENV if os.environ.get(k)}
    return StdioServerParameters(command=sys.executable, args=[str(HERE / conn["сервер"])], cwd=str(HERE),
                                 env=env or None)


SERVER_ENV = ("ONEC_BACKEND", "ONEC_ROLE", "FAKE_1C_CREATED", "DOCS_FOLDER", "DOCS_MAP", "WEB_BASE", "WEB_CDP",
              "WEB_MAP", "CONNECTIONS", "PYTHONIOENCODING")
