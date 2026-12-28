"""A mesma memória para a voz e para a escrita: o que os dois disseram por escrito entra na conversa, e a conversa vira um arquivo que o coordenador lê."""

from __future__ import annotations

import json
import logging
import os
import re
import time
from pathlib import Path
from typing import Any, Iterator

log = logging.getLogger("companion.diary")
TAIL = 600_000
FIRST, LATER = 10, 6
WORDS = 320
KEEP = 400
HIS = re.compile(r"^\[(?:Slack|WhatsApp|tela)[^\]]*\]\s*", re.IGNORECASE)


def _tail(path: Path) -> Iterator[dict[str, Any]]:
    try:
        with path.open("rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            f.seek(max(0, size - TAIL))
            lines = f.read().splitlines()[1 if size > TAIL else 0:]
    except OSError:
        return
    for line in lines:
        try:
            yield json.loads(line)
        except ValueError:
            continue


def _short(text: str) -> str:
    text = " ".join(re.sub(r"\]\([^)]*\)|<https?:[^|>]*\|?|[*`>\[]", " ", text).split())
    return text if len(text) <= WORDS else text[:WORDS].rsplit(" ", 1)[0] + "…"


class Diary:
    def __init__(self, profile_dir: str):
        self.dir = Path(profile_dir)
        self.voice = self.dir / "voz.jsonl"
        self._seen_his, self._seen_hers = -1, 0.0

    def written(self) -> list[str]:
        """O que foi dito por escrito desde a última vez que ela olhou, do mais antigo ao mais novo."""
        first = self._seen_his < 0
        days = sorted((self.dir / "main").glob("*.jsonl"))
        his = [(m["i"], _short(HIS.sub("", m["text"]))) for m in _tail(days[-1]) if m.get("kind") == "user" and HIS.match(m.get("text", ""))] if days else []
        hers = [(m["at"], _short(m["line"])) for m in _tail(self.dir / "slack-day.jsonl") if m.get("channel") is None and m.get("line")]
        limit = FIRST if first else LATER
        new_his = [t for i, t in his if i > self._seen_his][-limit:]
        new_hers = [t for at, t in hers if at > self._seen_hers][-limit:]
        self._seen_his = max([i for i, _ in his], default=max(0, self._seen_his))
        self._seen_hers = max([at for at, _ in hers], default=self._seen_hers)
        return [*(f"ele escreveu: {t}" for t in new_his), *(f"você escreveu: {t}" for t in new_hers)]

    def spoke(self, his: str | None, hers: str) -> None:
        entry = {"at": int(time.time() * 1000), **({"ele": his} if his else {}), "rika": hers}
        try:
            lines = self.voice.read_text(encoding="utf-8").splitlines()[-KEEP + 1:] if self.voice.exists() else []
            tmp = self.voice.with_suffix(".tmp")
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write("\n".join([*lines, json.dumps(entry, ensure_ascii=False)]) + "\n")
            os.replace(tmp, self.voice)
        except OSError as exc:
            log.warning("conversa não guardada: %s", exc)
