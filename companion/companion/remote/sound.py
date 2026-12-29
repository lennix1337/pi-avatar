"""O som do PC dele, na hora: pausar, trocar de música e mexer no volume, sem modelo e sem mouse. Quem executa é o pet."""

from __future__ import annotations

import asyncio
import re

ANSWER_S = 1.5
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


class Sound:
    def __init__(self, server):
        self.server = server
        self._ids = 0
        self._asked: dict[int, asyncio.Future] = {}

    async def order(self, arg: str) -> str | None:
        """Devolve a frase a dizer quando não deu certo."""
        what = parse(arg)
        pet = next((b for b in self.server.bodies if b.kind == "pet"), None)
        if not what or not pet:
            return NO_PET
        self._ids += 1
        mine = self._ids
        future = self._asked[mine] = asyncio.get_running_loop().create_future()
        pet.send_json({"t": "sound", "id": mine, **what})
        try:
            ok = await asyncio.wait_for(future, ANSWER_S)
        except asyncio.TimeoutError:
            return NO_PET
        finally:
            self._asked.pop(mine, None)
        return None if ok else NOTHING_PLAYS if arg.strip().lower() in MEDIA else NO_PET

    def done(self, msg: dict) -> None:
        future = self._asked.get(msg.get("id"))
        if future and not future.done():
            future.set_result(msg.get("ok") is True)
