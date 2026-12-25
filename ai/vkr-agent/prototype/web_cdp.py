"""Клиент Chrome DevTools Protocol для встроенного браузера приложения (QtWebEngine).

Приложение открывает отладочный порт только на 127.0.0.1 (`desktop/config.json`, `browser.cdp_port`).
Разведчик и исполнитель веба работают с вкладкой, где пользователь уже вошёл в систему, напрямую по
websocket страницы. Playwright `connect_over_cdp` с QtWebEngine не работает: при подключении он вызывает
`Browser.setDownloadBehavior`, а QtWebEngine отвечает «Browser context management is not supported»
(проверено 23.11.2026, Playwright 1.65.2, QtWebEngine 6.12 на Chromium 140). Создать вкладку через CDP
(`Target.createTarget`) тоже нельзя: «Not supported»; работа идёт в уже открытых вкладках.

Безопасный режим (`safe_mode`): все запросы проходят через `Fetch.requestPaused`, запросы кроме GET и HEAD
отклоняются, диалоги `confirm`/`alert` закрываются отказом. Исполнитель действий пропускает ровно один
ожидаемый запрос записи (`allow_once`): метод и путь подтверждённого человеком действия. Для разведчика
перехват только страховка: он и так не отправляет формы и не нажимает кнопки. GET-ссылки, меняющие данные (ловушки), перехват не ловит, их отсекает
разведчик по тексту и адресу ссылки. После отключения клиента перехват снимается сам.
"""

from __future__ import annotations

import json
import time
import urllib.request
from urllib.parse import urlsplit

from websockets.sync.client import connect

DEFAULT_ENDPOINT = "127.0.0.1:9223"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]"}
SAFE_METHODS = {"GET", "HEAD"}


class CdpError(RuntimeError):
    pass


def _check_local(endpoint: str) -> None:
    host = endpoint.rsplit(":", 1)[0]
    if host not in LOCAL_HOSTS:
        raise CdpError(f"Отладочный порт допускается только на этом компьютере, а не {host}")


def version(endpoint: str = DEFAULT_ENDPOINT, timeout: float = 2) -> dict:
    _check_local(endpoint)
    return json.loads(urllib.request.urlopen(f"http://{endpoint}/json/version", timeout=timeout).read())


def list_pages(endpoint: str = DEFAULT_ENDPOINT, timeout: float = 2) -> list[dict]:
    """Открытые вкладки браузера: id, url, title, webSocketDebuggerUrl."""
    _check_local(endpoint)
    targets = json.loads(urllib.request.urlopen(f"http://{endpoint}/json/list", timeout=timeout).read())
    return [t for t in targets if t.get("type") == "page"]


def find_page(prefix: str, endpoint: str = DEFAULT_ENDPOINT) -> dict | None:
    """Вкладка, адрес которой начинается с prefix (например, с адреса подключения из белого списка)."""
    return next((t for t in list_pages(endpoint) if t.get("url", "").startswith(prefix)), None)


def wait_page(prefix: str, endpoint: str = DEFAULT_ENDPOINT, timeout: float = 30) -> dict:
    """Дождаться вкладки с адресом prefix (окно браузера могло ещё не загрузить страницу)."""
    end = time.time() + timeout
    while True:
        try:
            target = find_page(prefix, endpoint)
            if target:
                return target
        except OSError:
            pass
        if time.time() > end:
            raise CdpError(f"Нет открытой вкладки с адресом {prefix}: откройте систему во встроенном браузере")
        time.sleep(0.3)


def wait_endpoint(endpoint: str = DEFAULT_ENDPOINT, timeout: float = 30) -> dict:
    end = time.time() + timeout
    while True:
        try:
            return version(endpoint, timeout=1)
        except OSError:
            if time.time() > end:
                raise CdpError(f"Отладочный порт {endpoint} не отвечает") from None
            time.sleep(0.3)


class Page:
    """Одна вкладка по websocket CDP. Сообщения обрабатываются в вызывающем потоке."""

    def __init__(self, ws_url: str, *, timeout: float = 15):
        _check_local(urlsplit(ws_url).netloc)
        self.timeout = timeout
        self.ws = connect(ws_url, max_size=64 * 2**20, open_timeout=5)
        self._id = 0
        self.events: list[dict] = []
        self.blocked: list[tuple[str, str]] = []
        self.dialogs: list[str] = []
        self._allowed: list[tuple[str, str]] = []
        self.passed: list[tuple[str, str]] = []
        self._handlers = {}
        self._safe = False
        for method in ("Page.enable", "Runtime.enable"):
            self.send(method)

    @classmethod
    def open(cls, prefix: str, endpoint: str = DEFAULT_ENDPOINT, *, wait: float = 0, **kwargs) -> "Page":
        target = wait_page(prefix, endpoint, wait)
        return cls(target["webSocketDebuggerUrl"], **kwargs)

    def __enter__(self) -> "Page":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def close(self) -> None:
        self.ws.close()

    # протокол

    def _post(self, method: str, params: dict | None = None) -> int:
        self._id += 1
        self.ws.send(json.dumps({"id": self._id, "method": method, "params": params or {}}))
        return self._id

    def _pump(self, timeout: float) -> dict:
        msg = json.loads(self.ws.recv(timeout=max(0.05, timeout)))
        if "method" in msg:
            self.events.append(msg)
            handler = self._handlers.get(msg["method"])
            if handler:
                handler(msg["params"])
        return msg

    def send(self, method: str, params: dict | None = None, timeout: float | None = None) -> dict:
        my = self._post(method, params)
        end = time.time() + (timeout or self.timeout)
        while True:
            left = end - time.time()
            if left <= 0:
                raise CdpError(f"{method}: нет ответа")
            msg = self._pump(left)
            if msg.get("id") == my:
                if "error" in msg:
                    raise CdpError(f"{method}: {msg['error'].get('message')}")
                return msg.get("result", {})

    def wait(self, method: str, since: int = 0, timeout: float | None = None) -> dict:
        end = time.time() + (timeout or self.timeout)
        seen = since
        while True:
            for event in self.events[seen:]:
                if event["method"] == method:
                    return event["params"]
            seen = len(self.events)
            left = end - time.time()
            if left <= 0:
                raise CdpError(f"Нет события {method}")
            try:
                self._pump(left)
            except TimeoutError:
                pass

    def idle(self, seconds: float) -> None:
        """Обработать события (перехват, диалоги) в течение seconds."""
        end = time.time() + seconds
        while (left := end - time.time()) > 0:
            try:
                self._pump(left)
            except TimeoutError:
                return

    # действия

    def js(self, expression: str):
        r = self.send("Runtime.evaluate", {"expression": expression, "returnByValue": True, "awaitPromise": True})
        if "exceptionDetails" in r:
            details = r["exceptionDetails"]
            raise CdpError(details.get("exception", {}).get("description") or details.get("text"))
        return r["result"].get("value")

    def url(self) -> str:
        return self.js("location.href")

    def navigate(self, url: str) -> str:
        """Переход с ожиданием загрузки. Возвращает итоговый адрес (после перенаправлений)."""
        since = len(self.events)
        result = self.send("Page.navigate", {"url": url})
        if result.get("errorText"):
            raise CdpError(f"Переход на {url}: {result['errorText']}")
        self.wait("Page.loadEventFired", since)
        return self.url()

    def ax_tree(self) -> list[dict]:
        return self.send("Accessibility.getFullAXTree").get("nodes", [])

    def screenshot(self) -> str:
        """PNG в base64."""
        return self.send("Page.captureScreenshot", {"format": "png"})["data"]

    # безопасный режим

    def safe_mode(self, on: bool = True) -> None:
        if on and not self._safe:
            self._handlers["Fetch.requestPaused"] = self._on_request
            self._handlers["Page.javascriptDialogOpening"] = self._on_dialog
            self.send("Fetch.enable", {"patterns": [{"urlPattern": "*", "requestStage": "Request"}]})
        elif not on and self._safe:
            self.send("Fetch.disable")
            self._handlers.pop("Fetch.requestPaused", None)
            self._handlers.pop("Page.javascriptDialogOpening", None)
        self._safe = on

    def allow_once(self, method: str, path: str) -> None:
        """Пропустить в безопасном режиме один запрос записи: подтверждённое человеком действие."""
        self._allowed.append((method.upper(), path))

    def clear_allowed(self) -> None:
        self._allowed.clear()

    def _on_request(self, params: dict) -> None:
        request = params["request"]
        key = (request["method"].upper(), urlsplit(request["url"]).path)
        if key[0] in SAFE_METHODS:
            self._post("Fetch.continueRequest", {"requestId": params["requestId"]})
        elif key in self._allowed:
            self._allowed.remove(key)
            self.passed.append(key)
            self._post("Fetch.continueRequest", {"requestId": params["requestId"]})
        else:
            self.blocked.append((request["method"], request["url"]))
            self._post("Fetch.failRequest", {"requestId": params["requestId"], "errorReason": "BlockedByClient"})

    def _on_dialog(self, params: dict) -> None:
        self.dialogs.append(params.get("message", ""))
        self._post("Page.handleJavaScriptDialog", {"accept": False})
