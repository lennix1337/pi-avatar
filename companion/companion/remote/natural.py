"""A voz natural, no processador desta máquina: Pokka Mini no timbre de uma gravação nossa (`vozes/`)."""

from __future__ import annotations

import asyncio
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import AsyncIterator

import numpy as np

log = logging.getLogger("companion.natural")
RATE = 24000
LANGS = {"pt": "pt-BR", "en": None, "es": None, "fr": None, "it": None, "de": None}
FIRST_S, NEXT_S = 0.3, 0.6   # o primeiro pedaço sai cedo; os outros, maiores, seguem a boca melhor


class NaturalVoice:
    def __init__(self, name: str):
        self.file = Path(__file__).parent / "vozes" / f"{name}.flac"
        self.ready = False
        self._pool = ThreadPoolExecutor(1)   # uma frase por vez, na ordem
        self._engine = self._voice = None

    async def load(self) -> None:
        await asyncio.get_running_loop().run_in_executor(self._pool, self._load)
        self.ready = True

    def _load(self) -> None:
        from pokka import PokkaTTS

        t0 = time.monotonic()
        self._engine = PokkaTTS.from_pretrained("bgub/pokka", variant="mini", backend="cpu")
        self._voice = self._engine.encode_voice(str(self.file))
        for _ in self._stream("Oi, tudo bem?", "pt"):
            pass
        log.info("voz natural pronta em %.1f s", time.monotonic() - t0)

    def _stream(self, text: str, lang: str):
        return self._engine.stream(text, lang, voice=self._voice, variety=LANGS[lang])

    def speaks(self, lang: str) -> bool:
        return self.ready and lang in LANGS

    async def pieces(self, text: str, lang: str) -> AsyncIterator[np.ndarray]:
        """Som em float32 a RATE, em pedaços prontos para tocar."""
        loop, out, stop = asyncio.get_running_loop(), asyncio.Queue(), False

        def make() -> None:
            held, size = [], int(FIRST_S * RATE)
            try:
                for chunk in () if stop else self._stream(text, lang):
                    if stop:
                        return
                    held.append(np.asarray(chunk, np.float32).reshape(-1))
                    if sum(map(len, held)) >= size:
                        loop.call_soon_threadsafe(out.put_nowait, np.concatenate(held))
                        held, size = [], int(NEXT_S * RATE)
                if held:
                    loop.call_soon_threadsafe(out.put_nowait, np.concatenate(held))
            except Exception as exc:
                loop.call_soon_threadsafe(out.put_nowait, exc)
            finally:
                loop.call_soon_threadsafe(out.put_nowait, None)

        self._pool.submit(make)
        try:
            while (piece := await out.get()) is not None:
                if isinstance(piece, Exception):
                    raise piece
                yield piece
        finally:
            stop = True
