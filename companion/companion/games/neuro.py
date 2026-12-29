"""O lado da Neuro no protocolo aberto de jogos dela (github.com/VedalAI/neuro-sdk, API/SPECIFICATION.md de 10/11/2026): o jogo que fala com ela fala com a Rika.

O que um jogo manda é dado. O texto dele só chega a quem decide a jogada, que não tem ferramenta nem etiqueta."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import uuid
from collections import deque
from pathlib import Path
from typing import Any, Callable

from ..remote.bodies import Peer

log = logging.getLogger("companion.games")
MAX_MESSAGE = 1 << 20
RESULT_S = 20.0          # o que a especificação dá ao jogo para responder a uma ação
NOTES, NOTE = 12, 600    # avisos do jogo que ela ainda tem na cabeça, e o tamanho de cada um
STATE, QUERY, SAYS = 12_000, 2_000, 400
ACTIONS, SCHEMA = 128, 8_000
LINE_S = 30.0            # fala de personagem que nunca disse que acabou
# Sem `Origin` é um programa. Com ela é uma página, e só vale a dela ou uma deste PC: um site qualquer, aberto no navegador dele, também chegaria aqui.
LOCAL_PAGE = re.compile(r"file://.*|https?://(localhost|127\.0\.0\.1)(:\d+)?")


def clean(text: object, limit: int = 120) -> str:
    """Uma linha curta e sem colchetes: não vira etiqueta nem fecha o contexto de quem lê."""
    return " ".join(re.sub(r"[\[\]{}<>]", " ", str(text or "")).split())[:limit]


def _text(value: object, limit: int) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


class Seat:
    """Um jogo ligado: o que ele oferece, o que contou e o que está pedindo agora."""

    def __init__(self, send: Callable[[dict[str, Any]], None], clock: Callable[[], float] = time.monotonic):
        self.send, self.clock = send, clock
        self.name = ""
        self.actions: dict[str, dict[str, Any]] = {}
        self.notes: deque[str] = deque(maxlen=NOTES)
        self.force: dict[str, Any] | None = None
        self.stirred = 0.0      # quando contou algo que pede reação; 0: nada
        self.last = ""          # a última jogada dela
        self.standing = ""      # quem está ganhando, nas palavras dela
        self._lines: dict[str, float] = {}
        self._results: dict[str, asyncio.Future] = {}

    @property
    def someone_speaks(self) -> bool:
        """Um personagem do jogo está falando em voz: ela não fala por cima."""
        now = self.clock()
        self._lines = {k: until for k, until in self._lines.items() if until > now}
        return bool(self._lines)

    def hear(self, command: str, data: dict[str, Any]) -> None:
        """Comando desconhecido ou torto é ignorado em silêncio, como manda a especificação."""
        if command == "startup":
            self.actions, self.force, self._lines = {}, None, {}
        elif command == "context":
            if message := _text(data.get("message"), NOTE):
                self.notes.append(message)
                if data.get("silent") is not True:
                    self.stirred = self.clock()
        elif command == "actions/register":
            for a in data.get("actions") if isinstance(data.get("actions"), list) else []:
                name = _text(a.get("name"), 100) if isinstance(a, dict) else ""
                schema = (a.get("schema") or {}) if name else {}
                if name and isinstance(schema, dict) and len(json.dumps(schema)) <= SCHEMA and (name in self.actions or len(self.actions) < ACTIONS):
                    self.actions[name] = {"description": _text(a.get("description"), NOTE), "schema": schema}
        elif command == "actions/unregister":
            for name in data.get("action_names") if isinstance(data.get("action_names"), list) else []:
                self.actions.pop(name, None) if isinstance(name, str) else None
        elif command == "actions/force":
            names = data.get("action_names")
            self.force = {"state": _text(data.get("state"), STATE), "query": _text(data.get("query"), QUERY), "names": [n for n in names if isinstance(n, str)] if isinstance(names, list) else [],
                          "ephemeral": data.get("ephemeral_context") is True, "silent": data.get("silent") is True, "priority": data.get("priority")}
        elif command == "action/result":
            future = self._results.pop(str(data.get("id")), None)
            if future and not future.done():
                ok = data.get("success") is True
                if ok:
                    self.force = None   # já aqui: o próximo pedido pode vir colado nesta resposta
                future.set_result((ok, _text(data.get("message"), NOTE)))
        elif command == "speech/started":
            line, ms = _text(data.get("id"), 256), data.get("expected_duration_ms")
            if line:
                self._lines[line] = self.clock() + (min(ms, 600_000) / 1000 + 2 if isinstance(ms, int) and ms > 0 else LINE_S)
                self.notes.append(f"{_text(data.get('speaker'), 200) or 'alguém'} diz: {_text(data.get('text'), SAYS)}")
                if data.get("reply") != "never":
                    self.stirred = self.clock()
        elif command == "speech/ended":
            self._lines.pop(_text(data.get("id"), 256), None)

    async def act(self, name: str, data: dict[str, Any]) -> tuple[bool | None, str]:
        """Joga e espera o jogo dizer se valeu. `None`: não respondeu, e o pedido dele caducou."""
        key = uuid.uuid4().hex
        future = self._results[key] = asyncio.get_running_loop().create_future()
        self.send({"command": "action", "data": {"id": key, "name": name, **({"data": json.dumps(data, ensure_ascii=False)} if self.actions[name]["schema"] else {})}})
        try:
            return await asyncio.wait_for(future, RESULT_S)
        except asyncio.TimeoutError:
            return None, ""
        finally:
            self._results.pop(key, None)

    def left(self) -> None:
        for future in self._results.values():
            if not future.done():
                future.set_result((None, ""))


class NeuroServer:
    """A porta dos jogos. `changed(seat, command)` conta cada mensagem; `command` vazio é o jogo que saiu."""

    def __init__(self, host: str, port: int, name: str, allowed: Peer, changed: Callable[[Seat, str], None], pages: dict[str, Path]):
        self.host, self.port, self.name, self.allowed, self.changed, self.pages = host, port, name, allowed, changed, pages
        self._server = None

    async def start(self) -> None:
        import websockets.asyncio.server as ws

        # Um jogo parado carregando uma fase não responde ao ping por um tempo: ele não caiu.
        self._server = await ws.serve(self._ws, self.host, self.port, max_size=MAX_MESSAGE, process_request=self._check, ping_timeout=90)
        log.info("jogos em ws://%s:%s", self.host, self.port)

    async def close(self) -> None:
        if self._server:
            self._server.close()

    async def _check(self, connection, request):
        origin = request.headers.get("Origin")
        if (origin and origin != f"http://{self.host}:{self.port}" and not LOCAL_PAGE.fullmatch(origin)) or not await self.allowed("%s:%s" % connection.remote_address[:2]):
            log.warning("jogo recusado: %s", connection.remote_address[0])
            return connection.respond(403, "")
        path = request.path.split("?")[0].strip("/")
        if request.headers.get("Upgrade", "").lower() == "websocket":
            return connection.respond(404, "") if path.endswith("voice") else None   # a conversa por voz do jogo é outro canal, que ela não usa
        if path not in self.pages:
            return connection.respond(404, "")
        page = connection.respond(200, self.pages[path].read_text(encoding="utf-8"))
        del page.headers["Content-Type"]
        page.headers["Content-Type"] = "text/html; charset=utf-8"
        return page

    async def _ws(self, connection) -> None:
        def send(msg: dict[str, Any]) -> None:
            asyncio.ensure_future(self._send(connection, json.dumps(msg, ensure_ascii=False)))

        seat = Seat(send)
        try:
            async for text in connection:
                try:
                    msg = json.loads(text)
                except (ValueError, RecursionError):
                    continue
                if not isinstance(msg, dict) or not isinstance(msg.get("command"), str) or not clean(msg.get("game")):
                    continue
                command, data = msg["command"], msg.get("data")
                seat.name = seat.name or clean(msg["game"], 40)
                seat.hear(command, data if isinstance(data, dict) else {})
                if command == "startup":
                    send({"command": "startup", "data": {"session": {"sessionId": uuid.uuid4().hex, "characterId": self.name.lower(), "displayName": self.name}}})
                self.changed(seat, command)
        except Exception as exc:
            log.info("jogo desligado: %s", type(exc).__name__)
        finally:
            seat.left()
            if seat.name:
                self.changed(seat, "")

    @staticmethod
    async def _send(connection, text: str) -> None:
        try:
            await connection.send(text)
        except Exception:
            pass   # a leitura da mesma conexão percebe a queda
