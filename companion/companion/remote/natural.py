"""A voz natural, no processador desta máquina: o Pokka repete o timbre e o tom de gravações nossas (`vozes/<nome>/`), uma por emoção.

As risadas são gravações prontas (`risos/<som>-<n>.flac`): o modelo só fala."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import random
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import AsyncIterator

import numpy as np
import soundfile as sf

from .speech import models_dir

log = logging.getLogger("companion.natural")
RATE = 24000
LANGS = {"pt": "pt-BR", "en": None, "es": None, "fr": None, "it": None, "de": None}
SLOW = 1.0          # gerou mais devagar que isto (tempo / duração): a máquina está cheia
LIGHT_S = 60.0      # tempo no modelo leve antes de tentar o bom de novo
FIRST_S, NEXT_S = 0.3, 0.6   # o primeiro pedaço sai cedo; os outros, maiores, seguem a boca melhor


class NaturalVoice:
    def __init__(self, name: str):
        self.folder = Path(__file__).parent / "vozes" / name
        self.ready = False
        self._pool = ThreadPoolExecutor(1)   # uma frase por vez, na ordem
        self._engine = self._light = None
        self._light_until = 0.0
        self._tones: dict[str, np.ndarray] = {}
        self._laughs: dict[str, list[np.ndarray]] = {}

    async def load(self) -> None:
        await asyncio.get_running_loop().run_in_executor(self._pool, self._load)
        self.ready = True

    def _load(self) -> None:
        from pokka import PokkaTTS

        t0 = time.monotonic()
        self._engine = PokkaTTS.from_pretrained("bgub/pokka", variant="pokka", backend="cpu")
        self._light = PokkaTTS.from_pretrained("bgub/pokka", variant="mini", backend="cpu")
        self._tones = {f.stem: self._tone(f) for f in self.folder.glob("*.flac")}
        for f in sorted(self.folder.glob("risos/*.flac")):
            self._laughs.setdefault(f.stem.partition("-")[0], []).append(sf.read(f, dtype="float32")[0])
        for _ in self._stream("Oi, tudo bem?", "pt", "neutral"):
            pass
        log.info("voz natural pronta em %.1f s", time.monotonic() - t0)

    def _tone(self, file: Path) -> np.ndarray:
        """O tom de uma gravação. Ler os 13 leva 20 s, então o resultado fica em disco."""
        saved = models_dir() / "tons" / f"{hashlib.sha1(file.read_bytes()).hexdigest()}.npy"
        if not saved.exists():
            saved.parent.mkdir(parents=True, exist_ok=True)
            np.save(saved, self._engine.encode_voice(str(file)))
        return np.load(saved)

    def _stream(self, text: str, lang: str, emotion: str):
        engine = self._light if time.monotonic() < self._light_until else self._engine
        return engine.stream(text, lang, voice=self._tones.get(emotion, self._tones["neutral"]), variety=LANGS[lang])

    def laugh(self, name: str) -> np.ndarray | None:
        """Uma das gravações desse riso, nunca a mesma duas vezes seguidas."""
        takes = self._laughs.get(name)
        if not takes:
            return None
        takes.append(takes.pop(random.randrange(max(1, len(takes) - 1))))
        return takes[-1]

    def _pace(self, sound_s: float, took_s: float) -> None:
        if sound_s > 1.0 and took_s > sound_s * SLOW and time.monotonic() >= self._light_until:
            self._light_until = time.monotonic() + LIGHT_S
            log.info("máquina cheia (%.1f s de som em %.1f s): modelo leve por %d s", sound_s, took_s, LIGHT_S)

    def speaks(self, lang: str) -> bool:
        return self.ready and lang in LANGS

    async def pieces(self, text: str, lang: str, emotion: str) -> AsyncIterator[np.ndarray]:
        """Som em float32 a RATE, em pedaços prontos para tocar."""
        loop, out, stop = asyncio.get_running_loop(), asyncio.Queue(), False

        def make() -> None:
            held, size, made, t0 = [], int(FIRST_S * RATE), 0, time.monotonic()
            try:
                for chunk in () if stop else self._stream(text, lang, emotion):
                    if stop:
                        return
                    held.append(np.asarray(chunk, np.float32).reshape(-1))
                    made += held[-1].size
                    if sum(map(len, held)) >= size:
                        loop.call_soon_threadsafe(out.put_nowait, np.concatenate(held))
                        held, size = [], int(NEXT_S * RATE)
                if held:
                    loop.call_soon_threadsafe(out.put_nowait, np.concatenate(held))
            except Exception as exc:
                loop.call_soon_threadsafe(out.put_nowait, exc)
            finally:
                self._pace(made / RATE, time.monotonic() - t0)
                loop.call_soon_threadsafe(out.put_nowait, None)

        self._pool.submit(make)
        try:
            while (piece := await out.get()) is not None:
                if isinstance(piece, Exception):
                    raise piece
                yield piece
        finally:
            stop = True
