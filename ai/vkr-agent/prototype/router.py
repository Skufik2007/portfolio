"""Агент-маршрутизатор на локальной модели (Ollama).

Маршрутизатор не вызывает инструменты и не отвечает по существу: он только определяет,
какой системе адресован запрос. Запрос не покидает компьютер, поэтому на этом шаге
персональные данные не уходят во внешние модели.

Используется нативный API Ollama (/api/chat) с JSON-схемой ответа (structured outputs):
модель обязана вернуть одно значение из заданного списка.
"""

import json
import os
import time

import httpx

import connections

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
ROUTER_MODEL = os.environ.get("ROUTER_MODEL", "dispatcher-qwen3.5-4b")

# Маршруты и описания систем берутся из реестра подключений (connections.json).
ROUTES = connections.routes()

SYSTEM_PROMPT = (
    "Ты маршрутизатор запросов сотрудника компании. Не отвечай на запрос и не выполняй его, "
    "только определи, какой системе он адресован.\n"
    + "\n".join(f"- {name}: {desc}" for name, desc in ROUTES.items())
    + "\nРазличай: заказ-наряд, ремонт или обслуживание машины, запчасть, услуга, цена, оплата, долг, "
    "а также вопросы о том, как в базе устроены клиенты, документы, отчёты и их правила, относятся к 1c; сделка, лид, задача, встреча, звонок, сообщение коллеге относятся к bitrix. "
    "Название клиента или марка машины сами по себе систему не определяют. "
    "Завести или изменить поставщика, клиента, автомобиль, запчасть, сотрудника или мастера (ФИО, должность, ИНН, цена) "
    "относится к 1c; поставить сотруднику задачу, написать ему или назначить встречу относится к bitrix; "
    "контакт, лид и сделка в CRM относятся к bitrix."
    # правила различения для систем, добавленных через реестр подключений (поле «правило»)
    + "".join(" " + c["правило"] for c in connections.connections() if c.get("правило"))
    + "\nЕсли запрос продолжает предыдущий (например, «а задних?»), выбери ту же систему, "
    "что и для предыдущего. Если текущий запрос отвечает на вопрос, который задала система "
    "(например, «да», «нет», «давай 39»), тоже выбери ту же систему. Ответь JSON вида {\"route\": \"...\"}."
)

SCHEMA = {
    "type": "object",
    "properties": {"route": {"type": "string", "enum": list(ROUTES)}},
    "required": ["route"],
}


class Router:
    def __init__(self, model: str = ROUTER_MODEL, base_url: str = OLLAMA_URL) -> None:
        self.model = model
        self._http = httpx.AsyncClient(base_url=base_url, timeout=120)

    async def route(
        self,
        text: str,
        previous: str | None = None,
        previous_route: str | None = None,
        last_answer: str | None = None,
        context: str | None = None,
    ) -> tuple[str, float]:
        """Возвращает (маршрут, время в секундах).

        previous и previous_route: предыдущий запрос и система, куда он был направлен; нужны,
        чтобы короткие продолжения («а задних?», «тогда на Логан») шли туда же.
        last_answer: последний ответ системы; нужен, чтобы ответ на её вопрос («нет», «да, на Весту»)
        шёл в ту же систему.
        context: система, открытая у пользователя на экране приложения (вкладка сайта, страница «Документы»);
        запрос без явных признаков другой системы относится к ней. Без context промпт прежний.
        """
        if previous is None:
            user = text
        else:
            where = f" (система {previous_route})" if previous_route else ""
            user = f"Предыдущий запрос{where}: {previous}\n"
            if last_answer:
                user += f"Ответ системы на него: {last_answer[:500]}\n"
            user += f"Текущий запрос: {text}"
        if context in ROUTES and context != "other":
            user = (f"Сейчас у пользователя на экране открыта система {context}: {ROUTES[context][:160]}. "
                    f"Запрос без явных слов о другой системе относится к {context}.\n"
                    + (user if previous is not None else f"Текущий запрос: {text}"))
        started = time.perf_counter()
        response = await self._http.post(
            "/api/chat",
            json={
                "model": self.model,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": user},
                ],
                "format": SCHEMA,
                "think": False,
                "stream": False,
                "options": {"temperature": 0},
            },
        )
        response.raise_for_status()
        elapsed = time.perf_counter() - started
        content = response.json()["message"]["content"]
        try:
            route = json.loads(content).get("route")
        except (ValueError, AttributeError):
            route = None
        return (route if route in ROUTES else "other"), elapsed

    async def aclose(self) -> None:
        await self._http.aclose()
