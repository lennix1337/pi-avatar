"""A turma: cada agente do quadro vira um pequeno espírito de luz perto dela (PROTOCOL.md, "Vida dela")."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from hashlib import md5
from typing import Any, Callable

COLORS = ("#3bd9c5", "#a48cff", "#ff74b6", "#ff8850", "#5ddc88", "#ff7681", "#b7c7da", "#ffd257", "#58b4ff", "#c3e35a")
LOOKS = 10   # enfeites que os corpos sabem desenhar
# A cor e o jeito saem só do nome, para não mudarem nunca. Os números foram escolhidos para as cores da equipe do painel se repetirem aqui.
COLOR_SEED, LOOK_SEED = "40310734", "2418"
DONE_S = 12.0         # o tempo da despedida
BLIND_S = 60.0        # sem sinal por mais que isso, ninguém sabe o que eles fazem
RECENT_S = 2 * 3600.0
REMEMBERED_S = 16 * 3600.0
NIGHT = (22, 7)       # de noite, quem trabalhou hoje dorme perto dela
TASK_MAX = 40


@dataclass
class Member:
    name: str
    tasks: list[str] = field(default_factory=list)
    steps: list[str] = field(default_factory=list)
    left: float | None = None   # quando saiu do quadro


def pick(name: str, seed: str, among: int) -> int:
    return md5((name.casefold() + seed).encode()).digest()[0] % among


def short(task: str) -> str:
    """O começo da tarefa, sem cortar palavra."""
    task = " ".join(task.split())
    return task if len(task) <= TASK_MAX else task[:TASK_MAX].rsplit(" ", 1)[0].rstrip(" ,.;:-") + "…"


class Crew:
    def __init__(self, clock: Callable[[], float] = time.monotonic, localtime: Callable[[], time.struct_time] = time.localtime):
        self.clock, self.localtime = clock, localtime
        self._known: dict[str, Member] = {}
        self._waits: dict[str, str] = {}   # quem espera por ele, e o quê
        self._seen_at = 0.0
        self.message: dict[str, Any] = {"t": "crew", "spirits": []}

    def look(self, board: dict[str, Any], briefs: dict[str, str]) -> dict[str, Any] | None:
        """A mensagem para os corpos, quando algo mudou."""
        now = self.clock()
        if board.get("state") != "sem-sinal":
            self._seen_at = now
            self._read(board, now)
        elif now - self._seen_at > BLIND_S:
            self._known = {}
        spirits = [self._spirit(m, state, briefs) for m in self._known.values() if (state := self._state(m, now))]
        message = {"t": "crew", "spirits": spirits}
        if message == self.message:
            return None
        self.message = message
        return message

    def _read(self, board: dict[str, Any], now: float) -> None:
        working: dict[str, Member] = {}
        for agent in board.get("agents", []):
            if name := str(agent.get("name") or "").strip():
                member = working.setdefault(name, Member(name))   # duas tarefas do mesmo agente são um espírito só
                member.tasks.append(str(agent.get("task") or ""))
                member.steps.append(str(agent.get("step") or ""))
        for name, member in self._known.items():
            if name not in working and member.left is None:
                member.left = now
        self._known = {**{n: m for n, m in self._known.items() if m.left is None or now - m.left < REMEMBERED_S}, **working}
        # O quadro não diz de quem é a pendência: só se sabe quando ela traz o nome.
        self._waits = {name: t["what"] for name in self._known for t in board.get("todo", [])
                       if t.get("what") and re.search(rf"\b{re.escape(name)}\b", f"{t['what']} {t.get('next') or ''}")}

    def _state(self, member: Member, now: float) -> str:
        if member.left is None:
            return "working"
        if now - member.left < DONE_S:
            return "done"
        if member.name in self._waits:
            return "waiting"
        hour = self.localtime().tm_hour
        return "sleeping" if hour >= NIGHT[0] or hour < NIGHT[1] else ""

    def _spirit(self, member: Member, state: str, briefs: dict[str, str]) -> dict[str, Any]:
        task = self._waits[member.name] if state == "waiting" else member.tasks[0]
        return {"id": member.name, "name": member.name, "color": COLORS[pick(member.name, COLOR_SEED, len(COLORS))], "look": pick(member.name, LOOK_SEED, LOOKS),
                "state": state, "task": briefs.get(task) or short(task)}

    def about(self, id: Any) -> dict[str, Any] | None:
        """O que o quadro sabe de um deles, para ela contar."""
        member = self._known.get(id) if isinstance(id, str) else None
        if not member:
            return None
        now = self.clock()
        doing = {"trabalhando em": member.tasks, "passo de agora": [s for s in member.steps if s]}
        rest = {"agora": "parado: já saiu desta tarefa", "parou há minutos": int((now - (member.left or now)) // 60), "a última tarefa": member.tasks, "espera por ele": self._waits.get(member.name)}
        return {"agente": member.name, **{k: v for k, v in (doing if member.left is None else rest).items() if v or v == 0}}

    def rested(self) -> list[str]:
        """Quem parou há pouco, para ela não responder que não sabe."""
        now = self.clock()
        return [f"{m.name}: parou há {int((now - m.left) // 60)} min, estava em {m.tasks[0]}" for m in self._known.values() if m.left is not None and now - m.left < RECENT_S]
