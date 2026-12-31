"""O repertório dela e as etiquetas do corpo: `[corpo:...]` vira `move`, `[mostrar:...]` vira `show` (PROTOCOL.md, "Free body")."""

from __future__ import annotations

import json
import logging
import os
import random
import re
from pathlib import Path
from typing import Any, Callable

from .. import protocol
from .corpo import compile_move, plain
from .initiative import Trigger
from .tags import Segment

log = logging.getLogger("companion.movimentos")
KEEP = 30           # movimentos guardados
IN_PROMPT = 14      # nomes que ela relembra em cada sessão
OWN_ODDS = 0.22     # entre as vezes em que falaria sozinha, quantas viram um movimento dela
SHOW_IDS = 1_000_000   # longe da numeração de `sound` e `launch`, que também respondem com `did`
HOWS = {"apontar": "point", "aponta": "point", "encostar": "touch", "encosta": "touch", "tocar": "touch", "espiar": "peek", "espia": "peek", "olhar": "look", "olha": "look",
        "circular": "circle", "circula": "circle", "circulo": "circle", "grifar": "underline", "grifa": "underline", "sublinhar": "underline", "sublinha": "underline",
        "seta": "arrow", "lupa": "lens", "ampliar": "lens", "amplia": "lens"}


class Repertoire:
    """Os movimentos que ela batizou, em palavras, ao lado da memória. Um nome só, uma descrição só; cheio, sai o que ela menos usa."""

    def __init__(self, path: Path):
        self.path = path
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            self.items = [{"name": str(m["name"]), "how": str(m["how"]), "used": int(m.get("used", 0))} for m in raw][-KEEP:]
        except (OSError, ValueError, TypeError, KeyError):
            self.items = []

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.items, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    def keep(self, name: str, how: str) -> None:
        name, how = " ".join(name.split())[:40], " ".join(how.split())[:240]
        old = next((m for m in self.items if plain(m["name"]) == plain(name)), None)
        self.items = [m for m in self.items if m is not old and plain(m["how"]) != plain(how)]
        if len(self.items) >= KEEP:
            self.items.remove(min(self.items, key=lambda m: m["used"]))
        self.items.append({"name": name, "how": how, "used": (old["used"] if old else 0) + 1})
        self._save()

    def find(self, text: str) -> tuple[dict, str] | None:
        """O movimento chamado por `text`, e o que sobrou dele: "pose de detetive rápido 2x" → a pose e "rápido 2x"."""
        asked = plain(text)
        for m in sorted(self.items, key=lambda m: -len(m["name"])):
            key = plain(m["name"])
            if asked == key or (asked.startswith(key) and not asked[len(key)].isalnum()):
                m["used"] += 1
                self.items = [*(x for x in self.items if x is not m), m]
                self._save()
                return m, asked[len(key):].strip(" ,;:=")
        return None

    @property
    def names(self) -> list[str]:
        return [m["name"] for m in self.items[-IN_PROMPT:]]


class Body:
    """Liga as etiquetas `[corpo:...]` e `[mostrar:...]` ao corpo, e lembra o que não deu certo."""

    def __init__(self, path: Path, rng: random.Random, send: Callable[[dict[str, Any]], None]):
        self.repertoire, self.rng, self.send = Repertoire(path), rng, send
        self._ids = 0
        self._shown: tuple[int, str] | None = None
        self._failed = self._how = ""   # `_how`: o último movimento, para "de novo"
        self.begin(may_show=False)

    def move(self, text: str) -> dict[str, Any] | None:
        self._ids += 1
        name, equals, how = (p.strip() for p in text.partition("="))
        extra = ""
        if equals:
            made = compile_move(how, f"m{self._ids}", name)
            if made and name:
                self.repertoire.keep(name, how)
        elif re.search(r"\b(?:de novo|outra vez|repete|igual)\b", plain(text)) and self._how:
            how, extra = self._how, plain(text)
            made = compile_move(f"{how}, {extra}", f"m{self._ids}")
        elif found := self.repertoire.find(text):
            name, extra = found[0]["name"], found[1]
            how = found[0]["how"]
            made = compile_move(f"{how}, {extra}" if extra else how, f"m{self._ids}", name)
        else:
            how = text
            made = compile_move(text, f"m{self._ids}")
        if made:
            self._how = how
        else:
            log.info("movimento sem nada que o corpo conheça (%d letras)", len(text))
        return made

    def begin(self, may_show: bool) -> None:
        self.moved, self._may_show, self._last, self._out = False, may_show, None, False

    def ride(self, seg: Segment) -> bool:
        """Uma etiqueta sem frase própria acompanha a frase anterior: já no ar, sai agora; ainda na fila, espera por ela."""
        if seg.text or seg.laugh:
            self._last, self._out = seg, False
            return False
        if self._last is None or not (seg.moves or seg.show):
            return False
        if self._out:
            self.perform(seg)
        else:
            self._last.moves += seg.moves
            self._last.show = self._last.show or seg.show
        return True

    def perform(self, seg: Segment) -> bool:
        """Só um por vez: outro na mesma frase substituiria este antes de ele aparecer."""
        self._out = self._out or seg is self._last
        if seg.show and self._may_show:
            self._show(seg.show)
        elif seg.moves and (made := self.move(seg.moves[0])):
            self.send(made)
        else:
            return False
        self.moved = True
        return True

    def _show(self, text: str) -> None:
        what, _, how = (p.strip(" \"“”'") for p in text.partition("|"))
        to = {"cursor": {"cursor": True}, "mouse": {"cursor": True}, "janela": {"window": True}}.get(plain(what), {"text": what[:80]})
        self._ids += 1
        self._shown = (SHOW_IDS + self._ids, what[:80])
        self.send(protocol.show(self._shown[0], to, HOWS.get(plain(how), "point")))

    def did(self, msg: dict[str, Any]) -> bool:
        """A resposta do corpo a um `show`. Falso quando o `did` não era daqui."""
        if not self._shown or msg.get("id") != self._shown[0]:
            return False
        what, self._shown = self._shown[1], None
        if msg.get("ok") is not True:
            self._failed = f"você tentou mostrar {json.dumps(what, ensure_ascii=False)} na tela dele e não deu: {str(msg.get('why') or 'não achei')[:80]}. Não diga que mostrou"
        return True

    def context(self) -> list[str]:
        failed, self._failed = self._failed, ""
        return [failed] if failed else []

    def memory(self) -> str:
        """Os nomes que ela pode repetir, para o começo da sessão."""
        return f"[seus movimentos guardados, para repetir com [corpo: nome]: {', '.join(self.repertoire.names)}]\n" if self.repertoire.names else ""

    def whim(self) -> Trigger | None:
        """Às vezes, no lugar de puxar assunto, ela só se mexe. Ocupa a vez da fala: nunca é mais agitação."""
        if self.rng.random() >= OWN_ODDS:
            return None
        names = self.repertoire.names
        if names and self.rng.random() < 0.4:
            return Trigger("silence", f"ninguém falou durante um tempo. Faça {json.dumps(self.rng.choice(names), ensure_ascii=False)} ou uma variação dele, com [corpo: ...] logo depois de no máximo quatro palavras, para você mesma")
        return Trigger("silence", "ninguém falou durante um tempo. Invente um movimento novo do seu jeito, sobre como você está agora, e dê um nome a ele: no máximo quatro palavras, e logo depois [corpo: nome = ...]")
