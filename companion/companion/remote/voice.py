"""A voz em modo remoto: sintetiza aqui, toca no corpo em que ele está; ouve o microfone que o corpo manda."""

from __future__ import annotations

import asyncio
import base64
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import aclosing
from typing import AsyncIterator

import numpy as np

from ..voice.lipsync import resample
from ..voice.vad import Segmenter, SegmenterConfig
from ..voiceapi import FirstAudioFn, MouthFn, Utterance, VoiceIO
from .bodies import Body, BodyServer
from .follow import Follower
from .natural import RATE as NATURAL_RATE, NaturalVoice
from .speech import FPS, FRAME, MIC_SR, OUT_RATE

log = logging.getLogger("companion.remote")
CPS = 16.0                  # ritmo da legenda quando ninguém ouve
WHILE_SPEAKING = 0.8        # limiar do VAD enquanto ela fala: o eco que sobra não a interrompe
REPLY_S = 8.0               # depois que ela responde a ele, o tempo para emendar sem repetir o nome
ANSWERING_S = 60.0          # enquanto a resposta não termina, ele ainda está na conversa
NAME_MS = 900               # sem ter sido chamada, confere com este tanto de fala se a frase começou pelo nome dela
EARLY_MS = 190              # nesse silêncio a transcrição já começa; se ele continuar falando, é refeita no fim
END_MS = 450                # silêncio que encerra a fala quando não dá para saber se ele terminou
DONE_MS = 320               # terminou a ideia: ela responde antes
HALF = 0.5                  # abaixo disso, a entonação é de quem parou no meio
THINKING_MS = 1600          # parou no meio: ela espera ele achar a palavra
MIN_PIECE = 24              # trecho menor que isto soa picado
MAX_IMAGE = 3 << 20
MAX_TEXT = 4000


def pieces(text: str) -> list[str]:
    """Trechos para sintetizar: a voz começa no primeiro, em vez de esperar a frase longa inteira."""
    out = [""]
    for part in re.split(r"(?<=[,;:])\s+", text):
        if len(out[-1]) >= MIN_PIECE and len(part) >= MIN_PIECE // 2:
            out.append(part)
        else:
            out[-1] = f"{out[-1]} {part}".strip()
    return out


class Mic:
    """O microfone aberto de um corpo: quadros de 32 ms → fala."""

    def __init__(self, vad):
        self.vad = vad
        self.segmenter = Segmenter(SegmenterConfig(end_silence_ms=END_MS))
        self.rest = np.zeros(0, np.float32)
        self.clock = 0.0
        self.to_her = False
        self.early: asyncio.Future | None = None
        self.named: bool | None = None   # esta fala chamou por ela? None: ainda não conferiu
        self.patience = END_MS

    def push(self, audio: np.ndarray, threshold: float | None) -> list[tuple[str, object]]:
        events: list[tuple[str, object]] = []
        self.rest = np.concatenate([self.rest, audio])
        while self.rest.size >= FRAME:
            frame, self.rest = self.rest[:FRAME], self.rest[FRAME:]
            self.clock += FRAME / MIC_SR
            events += self.segmenter.push(frame, self.vad(frame), self.clock, threshold, self.patience)
        return events


class RemoteVoice(VoiceIO):
    def __init__(self, server: BodyServer, speech, make_vad, fillers: tuple[str, ...] = ("Oi.",), names: tuple[str, ...] = (), natural: NaturalVoice | None = None):
        self.natural = natural
        self._called = re.compile(r"\b(?:%s)\b" % "|".join(map(re.escape, names)), re.IGNORECASE) if names else None
        self._talking_until = 0.0
        self.fillers = fillers
        self.server, self.speech, self.make_vad = server, speech, make_vad
        self._heard: asyncio.Queue[Utterance] = asyncio.Queue()
        self._mics: dict[Body, Mic] = {}
        self._image: str | None = None
        self._speaking: set[asyncio.Task] = set()
        self._tasks: set[asyncio.Task] = set()
        self._synth, self._play = asyncio.Semaphore(3 if speech.neural else 1), asyncio.Lock()
        self._ids = 0
        # Uma thread por modelo local; a voz neural é só rede, e a frase seguinte adianta. A fala dele é transcrita sem esperar a síntese da frase que ele acabou de cortar.
        self._mouth_pool, self._ear_pool = ThreadPoolExecutor(3 if speech.neural else 1), ThreadPoolExecutor(1)
        self._turn_pool = ThreadPoolExecutor(1)
        self._captions = self._sounds = 0
        self._caption: list[dict] = []
        server.on_body = self._on_body
        server.hold_caption = self._hold_caption
        server.on_leave = self._on_leave

    async def start(self) -> None:
        self._spawn(self._warm())
        if self.natural:
            self._spawn(self._load_natural())

    async def _load_natural(self) -> None:
        await self.natural.load()
        # A primeira boca carrega as contas dela e leva um segundo: aqui, não no meio da primeira frase.
        hum = 0.2 * np.sin(np.arange(NATURAL_RATE // 2, dtype=np.float32) * 0.05)
        await asyncio.get_running_loop().run_in_executor(self._ear_pool, Follower("Oi, tudo bem?", NATURAL_RATE, FPS).mouth, hum)

    async def _warm(self) -> None:
        await asyncio.get_running_loop().run_in_executor(self._mouth_pool, self.speech.warm, self.fillers)
        log.info("voz pronta")

    async def close(self) -> None:
        for task in self._tasks:
            task.cancel()
        self._mouth_pool.shutdown(wait=False, cancel_futures=True)
        self._ear_pool.shutdown(wait=False, cancel_futures=True)
        self._turn_pool.shutdown(wait=False, cancel_futures=True)

    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._done)

    def _done(self, task: asyncio.Task) -> None:
        self._tasks.discard(task)
        if not task.cancelled() and task.exception():
            log.error("a voz falhou", exc_info=task.exception())

    # --- ouvir --------------------------------------------------------
    async def listen(self) -> AsyncIterator[Utterance]:
        while True:
            yield await self._heard.get()

    def _utter(self, text: str, ended_at: float) -> None:
        image, self._image = self._image, None
        self._talking_until = time.monotonic() + ANSWERING_S
        self.server.broadcast(self.attending())
        self._heard.put_nowait(Utterance(text, ended_at, ended_at, image))

    def attending(self) -> dict:
        """Por quanto tempo ele pode falar sem chamar por ela; abaixo de zero, sempre."""
        return {"t": "attend", "for": round(max(0.0, self._talking_until - time.monotonic()), 1) if self._called else -1}

    async def _by_name(self, mic: Mic, said: np.ndarray) -> None:
        """Chamada pelo nome, ela já se vira para ele, sem esperar o fim da frase."""
        text = await asyncio.get_running_loop().run_in_executor(self._ear_pool, self.speech.transcribe, said)
        if self._called.search(text) and mic.named is False and mic.segmenter.in_turn:
            mic.named = True
            self.on_speech_start()

    def _on_body(self, body: Body, msg: dict) -> None:
        kind = msg["t"]
        if kind == "text" and isinstance(msg.get("text"), str) and msg["text"].strip():
            self._utter(msg["text"].strip()[:MAX_TEXT], time.monotonic())
        elif kind == "see" and isinstance(msg.get("jpeg"), str) and len(msg["jpeg"]) <= MAX_IMAGE:
            self._image = msg["jpeg"]
        elif kind == "mic":
            rate = int(msg.get("rate", MIC_SR))
            if not 8000 <= rate <= 96000:
                return
            audio = np.frombuffer(base64.b64decode(msg.get("pcm", "")), "<i2").astype(np.float32) / 32768
            mic = self._mics.get(body) or self._mics.setdefault(body, Mic(self.make_vad()))
            mic.to_her = msg.get("to_her") is True
            self._events(body, mic.push(resample(audio, rate, MIC_SR), WHILE_SPEAKING if self._speaking else None), mic.to_her)
            if self.on_speech_start and mic.named is None and not mic.to_her and not self._in_talk and (said := mic.segmenter.spoken(NAME_MS)) is not None:
                mic.named = False
                self._spawn(self._by_name(mic, said))
            self._ahead(mic)
        elif kind == "mic_off":
            self._on_leave(body)

    def _ahead(self, mic: Mic) -> None:
        """Transcreve na pausa, sem esperar a certeza de que ele terminou."""
        said = mic.segmenter.paused(EARLY_MS)
        if said is None:
            mic.early, mic.patience = None, END_MS
        elif mic.early is None:
            mic.early = asyncio.get_running_loop().run_in_executor(self._ear_pool, self.speech.transcribe, said)
            self._spawn(self._judge(mic, mic.early, said))

    async def _judge(self, mic: Mic, early: asyncio.Future, said: np.ndarray) -> None:
        """Quanto esperar nesta pausa: a entonação diz se ele terminou."""
        done = await asyncio.get_running_loop().run_in_executor(self._turn_pool, self.speech.ended, said)
        if done is not None and mic.early is early:
            mic.patience = DONE_MS if done >= HALF else THINKING_MS

    def _on_leave(self, body: Body) -> None:
        mic = self._mics.pop(body, None)
        if mic:
            self._events(body, mic.segmenter.flush(mic.clock), mic.to_her)

    def _events(self, body: Body, events: list[tuple[str, object]], to_her: bool) -> None:
        mic = self._mics.get(body)
        for kind, value in events:
            to_her = to_her or self._in_talk or bool(mic and mic.named)
            if kind != "start" and mic:
                mic.named = None
            if kind == "start" and to_her and self.on_speech_start:
                self.on_speech_start()
            elif kind == "drop":
                self._nothing()
            elif kind == "end":
                self._spawn(self._transcribe(body, value.audio, time.monotonic(), to_her, self._mics[body].early if body in self._mics else None))

    @property
    def listening(self) -> bool:
        """Um painel está com o microfone aberto: o programa que escuta é a página dela."""
        return any(body.kind == "painel" for body in self._mics)

    @property
    def _in_talk(self) -> bool:
        return not self._called or time.monotonic() < self._talking_until

    def _nothing(self) -> None:
        if self.on_speech_nothing:
            self.on_speech_nothing()

    async def _transcribe(self, body: Body, audio: np.ndarray, ended_at: float, to_her: bool, early: asyncio.Future | None) -> None:
        text = await (early or asyncio.get_running_loop().run_in_executor(self._ear_pool, self.speech.transcribe, audio))
        log.info("ouvi %.1f s em %.2f s", audio.size / MIC_SR, time.monotonic() - ended_at)
        if len(text) > 1 and (to_her or self._called.search(text)):
            body.used_at = time.monotonic()
            self.server.broadcast({"t": "heard", "text": text})
            self._utter(text, ended_at)
        else:
            self._nothing()

    # --- falar --------------------------------------------------------
    def _hold_caption(self, msg: dict) -> bool:
        """A legenda, o rosto e os gestos esperam o som da mesma frase: a síntese de uma frase longa leva segundos."""
        self._captions += msg["t"] == "say"
        if self._captions <= self._sounds:
            return False
        self._caption.append(msg)
        return True

    async def speak(self, text: str, emotion: str, on_mouth: MouthFn, on_first_audio: FirstAudioFn | None = None,
                    lang: str = "pt", laugh: str | None = None) -> None:
        task = asyncio.current_task()
        self._speaking.add(task)
        ready: asyncio.Queue = asyncio.Queue()
        maker = asyncio.create_task(self._make(text, emotion, lang, laugh, ready))
        try:
            async with self._play:
                ends_at = 0.0
                while (piece := await ready.get()) is not None:
                    pcm, mouth, seconds, rate, *words = piece
                    if not ends_at:
                        self._show_caption()
                        if pcm and on_first_audio:
                            on_first_audio(time.monotonic())
                    self._sound(pcm, mouth, seconds, rate, *words)
                    ends_at = max(ends_at, time.monotonic()) + seconds
                if not ends_at:
                    self._show_caption()   # sem som, o gesto e a legenda saem assim mesmo
                await maker
                await asyncio.sleep(max(0.0, ends_at - time.monotonic()))
        finally:
            maker.cancel()
            self._speaking.discard(task)
            if not self._speaking and time.monotonic() < self._talking_until:  # fala que ela puxou não abre a escuta
                self._talking_until = time.monotonic() + REPLY_S
                self.server.broadcast(self.attending())

    async def _make(self, text: str, emotion: str, lang: str, laugh: str | None, ready: asyncio.Queue) -> None:
        try:
            if self.natural:
                await self.natural.settled()
            if laugh and self.natural and self.server.speaker and (audio := self.natural.laugh(laugh)) is not None:
                self._put_natural(audio, ready)
            if not text:
                return
            if self.natural and self.natural.speaks(lang) and self.server.speaker and await self._make_natural(text, lang, self._tone(emotion), ready):
                return
            async with self._synth:
                # A voz neural é rápida e perde a entonação se a frase for picada.
                for part in [text] if self.speech.neural else pieces(text):
                    if not self.server.speaker:
                        ready.put_nowait((b"", [], len(part) / CPS, OUT_RATE))
                        continue
                    t0 = time.monotonic()
                    audio, mouth = await asyncio.get_running_loop().run_in_executor(self._mouth_pool, self.speech.synth, part, emotion, lang)
                    log.info("falei %.1f s em %.2f s", audio.size / OUT_RATE, time.monotonic() - t0)
                    ready.put_nowait((audio.tobytes(), mouth, audio.size / OUT_RATE, OUT_RATE))
        finally:
            ready.put_nowait(None)

    @staticmethod
    def _tone(emotion: str) -> str:
        """De madrugada, o que não pede emoção sai baixinho."""
        late = not 6 <= time.localtime().tm_hour < 23
        return "relaxed" if late and emotion == "neutral" else emotion

    def _put_natural(self, audio: np.ndarray, ready: asyncio.Queue, follower: Follower | None = None) -> None:
        pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
        if follower:
            began, known = follower.at, set(follower.starts)
            mouth = follower.mouth(audio)
            words = [[i, round(at - began, 2)] for i, at in follower.starts.items() if i not in known]
        else:
            mouth, words = self.speech.mouth(audio, NATURAL_RATE), []
        ready.put_nowait((pcm, mouth, audio.size / NATURAL_RATE, NATURAL_RATE, words))

    async def _make_natural(self, text: str, lang: str, emotion: str, ready: asyncio.Queue) -> bool:
        """Falso quando nada saiu: a outra voz diz a frase inteira."""
        t0, total = time.monotonic(), 0.0
        follower = Follower(text, NATURAL_RATE, FPS)
        try:
            async with aclosing(self.natural.pieces(text, lang, emotion)) as pieces_:
                async for audio in pieces_:
                    if not total:
                        log.info("voz natural: 1º som em %.2f s", time.monotonic() - t0)
                    self._put_natural(audio, ready, follower if follower.letters else None)
                    total += audio.size / NATURAL_RATE
        except Exception:
            log.exception("a voz natural parou depois de %.1f s", total)
        else:
            log.info("voz natural: %.1f s em %.2f s", total, time.monotonic() - t0)
        return total > 0

    def _show_caption(self) -> None:
        self._sounds += 1
        held, self._caption = self._caption, []
        for msg in held:
            self.server.broadcast(msg)

    def _sound(self, pcm: bytes, mouth: list, seconds: float, rate: int, words: list | None = None) -> None:
        self._ids += 1
        msg = {"t": "audio", "id": f"a{self._ids}", "rate": rate, "fps": FPS, "seconds": round(seconds, 3), "mouth": mouth, "pcm": "", **({"words": words} if words else {})}
        speaker = self.server.speaker if pcm else None
        self.server.broadcast(msg, but=speaker)
        if speaker:
            speaker.send_json({**msg, "pcm": base64.b64encode(pcm).decode()})

    def cancel(self) -> None:
        for task in list(self._speaking):
            if task is not asyncio.current_task():
                task.cancel()
        self._captions, self._caption = self._sounds, []
        self.server.broadcast({"t": "stop"})
