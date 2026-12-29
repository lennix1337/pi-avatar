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
# Os pesos exatos da voz que ele aprovou. Sem isto, um lançamento do autor troca a voz dela no reinício seguinte.
REVISION = "1d01f1defb43f71f35869675f0dd00be3a366ed1"
LANGS = {"pt": "pt-BR", "en": None, "es": None, "fr": None, "it": None, "de": None}
LOAD_S = 20.0
# O primeiro pedaço sai cedo, e cada um só cresce quando o que já está tocando dá tempo de fazê-lo: com 0,3 e logo 0,6 s,
# qualquer demora abria um buraco no meio da frase. Os maiores seguem a boca melhor.
PIECES_S = (0.3, 0.3, 0.4, 0.6)


class NaturalVoice:
    def __init__(self, name: str, kept: tuple[str, ...] = ()):
        """`kept`: falas curtas que ficam gravadas, para soar sem esperar a síntese."""
        self.kept = kept
        self._ready_lines: dict[str, np.ndarray] = {}
        self.folder = Path(__file__).parent / "vozes" / name
        self.ready = False
        self._loading: asyncio.Task | None = None
        self._pool = ThreadPoolExecutor(1)   # uma frase por vez, na ordem
        self._engine = None
        self._tones: dict[str, np.ndarray] = {}
        self._laughs: dict[str, list[np.ndarray]] = {}

    async def load(self) -> None:
        self._loading = asyncio.current_task()
        await asyncio.get_running_loop().run_in_executor(self._pool, self._load)
        self.ready = True

    async def settled(self) -> None:
        """Espera carregar: falar antes sairia com a voz reserva, que não é a dela. Se a carga falhar, a reserva atende."""
        if self._loading and not self._loading.done():
            await asyncio.wait([self._loading], timeout=LOAD_S)

    def _load(self) -> None:
        from pokka import PokkaTTS

        t0 = time.monotonic()
        self._engine = PokkaTTS.from_pretrained("bgub/pokka", variant="pokka", revision=REVISION, backend="cpu")
        self._tones = {f.stem: self._tone(f) for f in self.folder.glob("*.flac")}
        for f in sorted(self.folder.glob("risos/*.flac")):
            self._laughs.setdefault(f.stem.partition("-")[0], []).append(sf.read(f, dtype="float32")[0])
        for _ in self._stream("Oi, tudo bem?", "pt", "neutral"):
            pass
        for text in self.kept:
            self._ready_lines[text] = self._line(text)
        log.info("voz natural pronta em %.1f s", time.monotonic() - t0)

    def _line(self, text: str) -> np.ndarray:
        tone = hashlib.sha1((self.folder / "neutral.flac").read_bytes()).hexdigest()
        saved = models_dir() / "frases" / f"natural-{hashlib.sha1(f'{tone}|{text}'.encode()).hexdigest()}.npy"
        if not saved.exists():
            saved.parent.mkdir(parents=True, exist_ok=True)
            np.save(saved, np.concatenate([np.asarray(c, np.float32).reshape(-1) for c in self._stream(text, "pt", "neutral")]))
        return np.load(saved)

    def _tone(self, file: Path) -> np.ndarray:
        """O tom de uma gravação. Ler os 13 leva 20 s, então o resultado fica em disco."""
        saved = models_dir() / "tons" / f"{hashlib.sha1(file.read_bytes()).hexdigest()}.npy"
        if not saved.exists():
            saved.parent.mkdir(parents=True, exist_ok=True)
            np.save(saved, self._engine.encode_voice(str(file)))
        return np.load(saved)

    def _stream(self, text: str, lang: str, emotion: str):
        return self._engine.stream(text, lang, voice=self._tones.get(emotion, self._tones["neutral"]), variety=LANGS[lang])

    def laugh(self, name: str) -> np.ndarray | None:
        """Uma das gravações desse riso, nunca a mesma duas vezes seguidas."""
        takes = self._laughs.get(name)
        if not takes:
            return None
        takes.append(takes.pop(random.randrange(max(1, len(takes) - 1))))
        return takes[-1]

    def speaks(self, lang: str) -> bool:
        return self.ready and lang in LANGS

    async def pieces(self, text: str, lang: str, emotion: str) -> AsyncIterator[np.ndarray]:
        """Som em float32 a RATE, em pedaços prontos para tocar."""
        if lang == "pt" and text in self._ready_lines:
            yield self._ready_lines[text]
            return
        loop, out, stop = asyncio.get_running_loop(), asyncio.Queue(), False

        def make() -> None:
            held, sent = [], 0
            try:
                for chunk in () if stop else self._stream(text, lang, emotion):
                    if stop:
                        return
                    held.append(np.asarray(chunk, np.float32).reshape(-1))
                    if sum(map(len, held)) >= PIECES_S[min(sent, len(PIECES_S) - 1)] * RATE:
                        loop.call_soon_threadsafe(out.put_nowait, np.concatenate(held))
                        held, sent = [], sent + 1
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
