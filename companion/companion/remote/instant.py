"""O que o pet faz no PC dele na hora, sem modelo e sem mouse: o som, abrir um programa, abrir um site que ele disse pelo nome."""

from __future__ import annotations

import asyncio
import re

ANSWER_S = 1.5
OPEN_S = 4.0   # a lista de programas pode estar fria
STEP = 20   # "abaixa o volume", sem dizer quanto
MEDIA = {"pausar": "pause", "tocar": "play", "proxima": "next", "próxima": "next", "anterior": "previous"}
NOTHING_PLAYS = "[confused] Ué, não achei nada tocando aqui."
NO_PET = "[confused] Não alcancei o som do seu PC agora."


def parse(arg: str) -> dict | None:
    """`pausar`, `proxima`, `mudo`, `+20`, `-20`, `40` → o que o pet entende."""
    arg = arg.strip().lower().rstrip("%")
    if arg in MEDIA:
        return {"do": MEDIA[arg]}
    if arg in ("mudo", "som"):
        return {"do": "mute", "value": int(arg == "mudo")}
    if arg in ("mais", "menos"):
        return {"do": "by", "value": STEP if arg == "mais" else -STEP}
    if re.fullmatch(r"[+-]\d{1,3}", arg):
        return {"do": "by", "value": max(-100, min(100, int(arg)))}
    if re.fullmatch(r"\d{1,3}", arg):
        return {"do": "to", "value": min(100, int(arg))}
    return None


def site_he_named(name: str, his: str) -> str | None:
    """`youtube.com`, se ele disse "youtube". Sem isso, um texto na tela poderia mandar abrir o endereço de outro."""
    host = re.sub(r"^https?://", "", name.strip().lower()).rstrip("/")
    if not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", host):
        return None
    said = re.sub(r"[^a-z0-9]", "", his.lower())
    # O nome que vale é o do dono do endereço: em `youtube.outro.com`, é `outro`.
    label = re.sub(r"(\.(com|net|org|gov|edu|app|dev))?(\.[a-z]{2})?$", "", host).split(".")[-1]
    return host if len(label) > 2 and label.replace("-", "") in said else None


class Instant:
    def __init__(self, server):
        self.server = server
        self._ids = 0
        self._asked: dict[int, asyncio.Future] = {}

    async def sound(self, arg: str) -> str | None:
        """Devolve a frase a dizer quando não deu certo."""
        what = parse(arg)
        ok = await self._ask({"t": "sound", **what}, ANSWER_S) if what else None
        return None if ok else NOTHING_PLAYS if ok is False and arg.strip().lower() in MEDIA else NO_PET

    async def open(self, name: str, his: str) -> bool:
        """Um programa instalado ou um site; `False` quando não achou, e aí é com as mãos."""
        site = site_he_named(name, his)
        return bool(await self._ask({"t": "launch", **({"site": site} if site else {"program": name.strip()[:60]})}, OPEN_S))

    async def _ask(self, msg: dict, seconds: float) -> bool | None:
        """`None` quando o pet não está ou não respondeu."""
        pet = next((b for b in self.server.bodies if b.kind == "pet"), None)
        if not pet:
            return None
        self._ids += 1
        mine = self._ids
        future = self._asked[mine] = asyncio.get_running_loop().create_future()
        pet.send_json({**msg, "id": mine})
        try:
            return await asyncio.wait_for(future, seconds)
        except asyncio.TimeoutError:
            return None
        finally:
            self._asked.pop(mine, None)

    def done(self, msg: dict) -> None:
        future = self._asked.get(msg.get("id"))
        if future and not future.done():
            future.set_result(msg.get("ok") is True)
