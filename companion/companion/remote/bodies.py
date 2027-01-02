"""Os corpos da companheira: TCP com JSON por linha (pet nativo) e WebSocket (painel). Mesmo contrato, PROTOCOL.md."""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import time
from typing import Any, Awaitable, Callable

from .. import protocol

log = logging.getLogger("companion.bodies")
MAX_LINE = 4 << 20
MAX_QUEUE = 8 << 20  # corpo que não lê (aba congelada, rede caída) é solto em vez de acumular áudio
# Som de microfone não conta: aberto o dia todo, ele faria a voz dela sair sempre no mesmo corpo. Conta a fala que era com ela.
HIS_ACTIONS = ("text", "wrote", "poke", "crewtap", "see", "act", "halt")

STAYS_S = 4.0   # trocar de janela por um instante não a faz ir e voltar
HIDDEN_S = 0.8  # com a aba escondida não há o que esperar, só o tempo de passar por ela
RELOAD_S = 2.5  # a página que recarrega volta logo

Peer = Callable[[str], Awaitable[bool]]


async def tailscale_peer(address: str) -> bool:
    """Só um aparelho dele na rede Tailscale, nunca esta máquina: daqui um agente poderia falar como se fosse ele."""
    async def ask(*args: str) -> dict:
        proc = await asyncio.create_subprocess_exec("tailscale", *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        out, _ = await asyncio.wait_for(proc.communicate(), 5)
        return json.loads(out)

    try:
        me, peer = await asyncio.gather(ask("status", "--peers=false", "--json"), ask("whois", "--json", address))
        return peer["Node"]["User"] == me["Self"]["UserID"] and peer["Node"]["StableID"] != me["Self"]["ID"]
    except (OSError, ValueError, KeyError, asyncio.TimeoutError):
        return False


class Body:
    def __init__(self, write: Callable[[str], None], backlog: Callable[[], int], drop: Callable[[], None]):
        self._write, self._backlog, self.drop = write, backlog, drop
        self.kind = "?"
        self.audio = False
        self.used_at = 0.0
        self.screen = ""   # a tela que ele tem aberta no painel
        self.seen_at = 0.0  # desde quando ele olha para este painel; 0: não está olhando

    def send(self, text: str) -> None:
        if self._backlog() > MAX_QUEUE:
            log.warning("%s não lê; solto", self.kind)
            self.drop()
            return
        self._write(text)

    def send_json(self, msg: dict[str, Any]) -> None:
        self.send(json.dumps(msg, ensure_ascii=False, separators=(",", ":")))


class BodyServer:
    """Mesma interface do PetServer, com vários corpos. `on_body(body, msg)` recebe o que é da voz (mic, text, see)."""

    def __init__(self, host: str, port: int, ws_port: int, token: str, allowed: Peer = tailscale_peer):
        self.host, self.port, self.ws_port, self.token, self.allowed = host, port, ws_port, token, allowed
        self.on_message: Callable[[dict[str, Any]], None] | None = None
        self.on_connect: Callable[[], None] | None = None
        self.on_body: Callable[[Body, dict[str, Any]], None] | None = None
        self.on_leave: Callable[[Body], None] | None = None
        self.on_look: Callable[[str], None] | None = None   # ele escolheu outra personagem em um dos corpos
        self.on_halt: Callable[[], None] | None = None
        self.on_glance: Callable[[dict[str, Any]], None] | None = None
        self.on_did: Callable[[dict[str, Any]], None] | None = None
        self.on_act: Callable[[Body, dict[str, Any]], None] | None = None
        self.hold_caption: Callable[[dict[str, Any]], bool] = lambda msg: False
        self.greeting: Callable[[], list[dict[str, Any]]] = lambda: []
        self.bodies: list[Body] = []
        self.home: Body | None = None   # onde ela está: um corpo só, nunca dois
        self._settling: asyncio.TimerHandle | None = None
        self._servers: list[Any] = []

    @property
    def connected(self) -> bool:
        return bool(self.bodies)

    @property
    def speaker(self) -> Body | None:
        """O corpo que toca som: onde ela está; sem som ali, o último em que ele mexeu, entre os que têm."""
        if self.home in self.bodies and self.home.audio:
            return self.home
        return max((b for b in self.bodies if b.audio), key=lambda b: b.used_at, default=None)

    @property
    def last_used(self) -> Body | None:
        return max(self.bodies, key=lambda b: b.used_at, default=None)

    def _chosen(self) -> Body | None:
        """No painel que ele está olhando; senão na área de trabalho; sem pet, no painel que houver."""
        looked = [b for b in self.bodies if b.seen_at]
        if looked:
            return max(looked, key=lambda b: b.seen_at)
        pets = [b for b in self.bodies if b.kind == "pet"]
        return max(pets or self.bodies, key=lambda b: b.used_at, default=None)

    def _settle(self, wait: float = 0.0) -> None:
        if self._settling:
            self._settling.cancel()
            self._settling = None
        if wait:
            self._settling = asyncio.get_running_loop().call_later(wait, self._settle)
            return
        chosen = self._chosen()
        if chosen is self.home:
            return
        self.home = chosen
        for body in list(self.bodies):
            body.send_json(self._home_for(body))
        log.info("ela está no %s", chosen.kind if chosen else "nada")

    def _home_for(self, body: Body) -> dict[str, Any]:
        return {"t": "home", "you": body is self.home, "body": self.home.kind if self.home else ""}

    async def start(self) -> None:
        import websockets.asyncio.server as ws

        self._servers.append(await asyncio.start_server(self._tcp, self.host, self.port, limit=MAX_LINE))
        self._servers.append(await ws.serve(self._ws, "127.0.0.1", self.ws_port, max_size=MAX_LINE, process_request=self._check))
        log.info("corpos em %s:%s e ws 127.0.0.1:%s", self.host, self.port, self.ws_port)

    async def close(self) -> None:
        for body in list(self.bodies):
            body.drop()
        for server in self._servers:
            server.close()

    def send(self, msg: dict[str, Any]) -> None:
        if msg.get("t") == "mouth":
            return  # a boca vai dentro de `audio`
        if msg.get("t") in ("say", "gesture", "move", "show") and self.hold_caption(msg):
            return
        self.broadcast(msg)

    def broadcast(self, msg: dict[str, Any], but: Body | None = None) -> None:
        text = json.dumps(msg, ensure_ascii=False, separators=(",", ":"))
        # Só o corpo em que ela está procura o que mostrar e responde.
        for body in [self.home] if msg.get("t") == "show" and self.home else list(self.bodies):
            if body is not but:
                body.send(text)

    # --- conexões -----------------------------------------------------
    def _check(self, connection, request):
        if not hmac.compare_digest(request.headers.get("Authorization", ""), f"Bearer {self.token}"):
            return connection.respond(403, "")
        return None

    async def _ws(self, connection) -> None:
        body = Body(lambda text: asyncio.ensure_future(self._ws_send(connection, text)) and None,
                    lambda: connection.transport.get_write_buffer_size(), lambda: connection.transport.abort())
        async def lines():
            async for text in connection:
                yield text
        await self._serve(body, lines())

    @staticmethod
    async def _ws_send(connection, text: str) -> None:
        try:
            await connection.send(text)
        except Exception:
            pass  # a leitura da mesma conexão percebe a queda e tira o corpo da lista

    async def _tcp(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        address = "%s:%s" % writer.get_extra_info("peername")[:2]
        if not await self.allowed(address):
            log.warning("corpo recusado: %s", address)
            writer.close()
            return
        body = Body(lambda text: writer.write((text + "\n").encode()), lambda: writer.transport.get_write_buffer_size(),
                    lambda: writer.transport.abort())
        async def lines():
            while line := await reader.readline():
                yield line
        try:
            await self._serve(body, lines())
        finally:
            writer.close()

    async def _serve(self, body: Body, lines) -> None:
        self.bodies.append(body)
        try:
            async for line in lines:
                msg = protocol.decode(line)
                if msg is not None:
                    try:
                        self._handle(body, msg)
                    except Exception:
                        log.exception("erro tratando %s", msg.get("t"))
        except (ConnectionError, ValueError):
            pass
        except Exception as exc:
            log.info("conexão encerrada: %s", type(exc).__name__)
        finally:
            self.bodies.remove(body)
            # Ao recarregar, a página diz que se escondeu e só então cai: vale onde ela está, não se ele ainda olhava.
            self._settle(wait=RELOAD_S if body is self.home and self.bodies else 0.0)
            if self.on_leave:
                self.on_leave(body)
            log.info("%s saiu", body.kind)

    def _handle(self, body: Body, msg: dict[str, Any]) -> None:
        kind = msg["t"]
        if kind == "hello":
            new, had = body.kind == "?", body.audio
            body.kind, body.audio = str(msg.get("body", "pet"))[:20], msg.get("audio") is True
            if body.audio and not had:
                body.used_at = time.monotonic()
            if new:
                log.info("%s entrou", body.kind)
                for first in self.greeting():
                    body.send_json(first)
                if self.on_connect:
                    self.on_connect()
                if not self._settling:   # a página recarregada ainda vai dizer se ele a olha
                    self._settle()
                    body.send_json(self._home_for(body))
            return
        if kind in HIS_ACTIONS:
            body.used_at = time.monotonic()
        if kind == "seen":
            on = msg.get("on") is True
            if on and not body.seen_at:
                body.seen_at = time.monotonic()
                self._settle()
            elif not on and (body.seen_at or self._settling):
                body.seen_at = 0.0
                self._settle(wait=HIDDEN_S if msg.get("hidden") else STAYS_S)
            return
        if kind in ("poke", "crewtap", "wrote", "sense", "played"):
            if self.on_message:
                self.on_message(msg)
        elif kind == "screen":
            body.screen = str(msg.get("name") or "")[:200]
        elif kind == "look":
            if self.on_look and isinstance(msg.get("name"), str) and 0 < len(msg["name"]) <= 80:
                self.on_look(msg["name"])
                self.broadcast({"t": "look", "name": msg["name"]}, but=body)
        elif kind == "beat":
            self.broadcast({"t": "beat", "period": msg.get("period"), "ago": msg.get("ago")}, but=body)
        elif kind == "glance":
            if self.on_glance:
                self.on_glance(msg)
        elif kind == "did":
            if self.on_did:
                self.on_did(msg)
        elif kind == "halt":
            if self.on_halt:
                self.on_halt()
        elif kind == "act":
            if self.on_act:
                self.on_act(body, msg)
        elif self.on_body:
            self.on_body(body, msg)


class PetRpc:
    """Correlaciona pedidos e respostas por `id` com o pet conectado ao `BodyServer`."""

    def __init__(self, server: Any):
        self.server = server
        self._ids = 0
        self._asked: dict[int, asyncio.Future[dict[str, Any]]] = {}

    @property
    def pending(self) -> list[asyncio.Future[dict[str, Any]]]:
        return list(self._asked.values())

    async def wait_pending(self, timeout: float) -> None:
        if pending := self.pending:
            await asyncio.wait(pending, timeout=timeout)

    async def ask(self, msg: dict[str, Any], timeout: float) -> dict[str, Any] | None:
        pet = next((b for b in self.server.bodies if b.kind == "pet"), None)
        if not pet:
            return None
        self._ids += 1
        mine = self._ids
        future: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self._asked[mine] = future
        try:
            pet.send_json({**msg, "id": mine})
            return await asyncio.wait_for(future, timeout)
        except asyncio.TimeoutError:
            return None
        finally:
            self._asked.pop(mine, None)

    def resolve(self, msg: dict[str, Any]) -> bool:
        msg_id = msg.get("id")
        if not isinstance(msg_id, int) or isinstance(msg_id, bool):
            return False
        future = self._asked.pop(msg_id, None)
        if future and not future.done():
            future.set_result(msg)
            return True
        return False
