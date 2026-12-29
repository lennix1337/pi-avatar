"""Lembretes e timers que ele pede falando. Ficam em disco e tocam sem modelo: na hora, mesmo sem cota e depois de um reinício."""

from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable

MAX = 40


def when(text: str, now: float) -> float | None:
    """"+20" (minutos), "18:00", "amanhã 9:00" ou "30/12 9:00" → epoch. Hora que já passou é a de amanhã."""
    text = text.strip().lower()
    if m := re.fullmatch(r"\+\s*(\d+(?:[.,]\d+)?)", text):
        minutes = float(m[1].replace(",", "."))
        return now + 60 * minutes if 0 < minutes <= 60 * 24 * 60 else None
    m = re.fullmatch(r"(?:(amanh[ãa]|\d{1,2}/\d{1,2})\s+)?(\d{1,2}):(\d{2})", text)
    if not m or int(m[2]) > 23 or int(m[3]) > 59:
        return None
    here = datetime.fromtimestamp(now)
    at = here.replace(hour=int(m[2]), minute=int(m[3]), second=0, microsecond=0)
    if not m[1]:
        return (at if at > here else at + timedelta(days=1)).timestamp()
    if m[1].startswith("amanh"):
        return (at + timedelta(days=1)).timestamp()
    day, month = map(int, m[1].split("/"))
    try:
        at = at.replace(day=day, month=month)
        return (at if at > here else at.replace(year=at.year + 1)).timestamp()
    except ValueError:
        return None


class Reminders:
    def __init__(self, path: Path, clock: Callable[[], float] = time.time):
        self.path, self.clock = path, clock
        try:
            self.items = [(float(at), str(text)) for at, text in json.loads(path.read_text(encoding="utf-8"))]
        except (OSError, ValueError, TypeError):
            self.items = []

    def _save(self) -> None:
        self.items = sorted(self.items)[:MAX]
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.items, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.path)

    def order(self, arg: str) -> bool:
        """`quando|frase` marca; `cancelar|palavras` desmarca. Falso quando não deu para entender."""
        moment, _, text = arg.partition("|")
        text = " ".join(text.split())[:200]
        if moment.strip().lower() == "cancelar":
            words = set(re.findall(r"\w{4,}", text.casefold()))
            kept = [i for i in self.items if text and not words & set(re.findall(r"\w{4,}", i[1].casefold()))]
            found, self.items = len(kept) < len(self.items), kept
            self._save()
            return found
        at = when(moment, self.clock())
        if at is None or not text or len(self.items) >= MAX:
            return False
        self.items.append((at, text))
        self._save()
        return True

    def due(self) -> tuple[float, str] | None:
        return self.items[0] if self.items and self.items[0][0] <= self.clock() else None

    def done(self) -> None:
        self.items.pop(0)
        self._save()

    def context(self) -> list[str]:
        if not self.items:
            return []
        label = lambda at: time.strftime("%H:%M" if at - self.clock() < 43200 else "%d/%m %H:%M", time.localtime(at))
        return ["lembretes que você já marcou: " + json.dumps([f"{label(at)} {text}" for at, text in self.items[:8]], ensure_ascii=False)]
