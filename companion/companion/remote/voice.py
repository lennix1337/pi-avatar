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
from .lesson import DONE, FEWEST, FORGET, FORGOT, TEACH, WAIT_S, Lesson
from .natural import RATE as NATURAL_RATE, NaturalVoice
from .speech import FPS, FRAME, MIC_SR, OUT_RATE, SileroOnnx, models_dir
from .wake import Ear, Name, Spoken

log = logging.getLogger("companion.remote")
CPS = 16.0                  # ritmo da legenda quando ninguém ouve
WHILE_SPEAKING = 0.8        # limiar do VAD enquanto ela fala: o eco que sobra não a interrompe
REPLY_S = 8.0               # depois que ela responde a ele, o tempo para emendar sem repetir o nome
ANSWERING_S = 60.0          # enquanto a resposta não termina, ele ainda está na conversa
NAME_MS = 900               # sem o ouvido do som, confere com este tanto de fala se a frase começou pelo nome dela
AGAIN_S = 8.0               # chamou e ela não ouviu: ele repete dentro deste tempo
EARLY_MS = 190              # nesse silêncio a transcrição já começa; se ele continuar falando, é refeita no fim
END_MS = 450                # silêncio que encerra a fala quando não dá para saber se ele terminou
DONE_MS = 320               # terminou a ideia: ela responde antes
HALF = 0.5                  # abaixo disso, a entonação é de quem parou no meio
THINKING_MS = 1600          # parou no meio: ela espera ele achar a palavra
MIN_PIECE = 24              # trecho menor que isto soa picado
MAX_IMAGE = 3 << 20
MAX_TEXT = 4000
MIC_QUEUE_MAX = 64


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

    def __init__(self, vad=None, ear: Ear | None = None):
        self.vad, self.ear = vad, ear
        self.note: tuple[float, float] | None = None     # a maior nota do nome nesta fala, e quando
        self.note_at = 0.0
        self.segmenter = Segmenter(SegmenterConfig(end_silence_ms=END_MS))
        self.rest = np.zeros(0, np.float32)
        self.clock = 0.0
        self.to_her = False
        self.early: asyncio.Future | None = None
        self.named = False               # nesta fala, ele já chamou por ela
        self.checked = False             # a transcrição do começo desta fala já foi pedida
        self.over = False                # esta fala começou por cima da dela
        self.patience = END_MS

    def push(self, audio: np.ndarray, threshold: float | None) -> list[tuple[str, object]]:
        events: list[tuple[str, object]] = []
        self.rest = np.concatenate([self.rest, audio])
        while self.rest.size >= FRAME:
            frame, self.rest = self.rest[:FRAME], self.rest[FRAME:]
            self.clock += FRAME / MIC_SR
            new = self.segmenter.push(frame, self.vad(frame), self.clock, threshold, self.patience)
            events += new
            if any(kind == "start" for kind, _ in new):
                self.note = None
            note = self.ear.push(frame, self.segmenter.in_turn) if self.ear else None
            if note and (self.note is None or max(note) > max(self.note)):
                self.note, self.note_at = note, self.clock
        return events

    def call(self, segment) -> np.ndarray | None:
        """Só o pedaço da fala em que está o nome."""
        if not self.note:
            return None
        end = segment.audio.size - int((self.clock - self.note_at) * MIC_SR)
        return segment.audio[max(0, end - int(1.2 * MIC_SR)):end + MIC_SR // 5]


class _MicWorker:
    """Fila limitada e executor dedicado (1 thread) por microfone aberto."""

    def __init__(self, mic: Mic, queue: asyncio.Queue[tuple[int, str, bool] | None], pool: ThreadPoolExecutor):
        self.mic = mic
        self.queue = queue
        self.pool = pool
        self.task: asyncio.Task | None = None
        self.closed = False


class RemoteVoice(VoiceIO):
    def __init__(self, server: BodyServer, speech, make_vad, fillers: tuple[str, ...] = ("Oi.",), names: tuple[str, ...] = (), natural: NaturalVoice | None = None, name: Name | None = None, by_sound: bool = False):
        self.natural = natural
        self._called = Spoken(names) if names else None
        self.name = name if names else None
        self.by_sound = by_sound and self.name is not None
        self.lesson = Lesson(self.name) if self.name else None
        self._waiting: asyncio.TimerHandle | None = None
        self._missed: tuple[float, np.ndarray] | None = None   # uma fala curta que quase foi o nome
        self._talking_until = 0.0
        self.fillers = fillers
        self.server, self.speech, self.make_vad = server, speech, make_vad
        self._heard: asyncio.Queue[Utterance] = asyncio.Queue()
        self._mics: dict[Body, Mic] = {}
        self._mic_workers: dict[Body, _MicWorker] = {}
        self._vad_session = None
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
        if self.by_sound and self.name.his is None and len(self.name.takes) >= FEWEST:
            self._spawn(asyncio.to_thread(self.name.learn))     # a rede mudou desde a aula: as mesmas gravações bastam

    async def _load_natural(self) -> None:
        await self.natural.load()
        # A primeira boca carrega as contas dela e leva um segundo: aqui, não no meio da primeira frase.
        hum = 0.2 * np.sin(np.arange(NATURAL_RATE // 2, dtype=np.float32) * 0.05)
        await asyncio.get_running_loop().run_in_executor(self._ear_pool, Follower("Oi, tudo bem?", NATURAL_RATE, FPS).mouth, hum)

    async def _warm(self) -> None:
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(self._mouth_pool, self.speech.warm, self.fillers)
        if self.make_vad is SileroOnnx and self._vad_session is None:
            path = models_dir() / "silero_vad.onnx"
            if path.exists():
                try:
                    self._vad_session = await loop.run_in_executor(self._turn_pool, SileroOnnx.load_session, path)
                except Exception as exc:
                    log.warning("sem aquecer o VAD (%s)", exc)
        log.info("voz pronta")

    async def close(self) -> None:
        tasks = tuple(self._tasks)
        for task in tasks:
            task.cancel()
        for worker in list(self._mic_workers.values()):
            worker.closed = True
            worker.pool.shutdown(wait=False, cancel_futures=True)
        self._mic_workers.clear()
        self._mics.clear()
        self._mouth_pool.shutdown(wait=False, cancel_futures=True)
        self._ear_pool.shutdown(wait=False, cancel_futures=True)
        self._turn_pool.shutdown(wait=False, cancel_futures=True)
        await asyncio.gather(*tasks, return_exceptions=True)

    def _spawn(self, coro) -> asyncio.Task:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._done)
        return task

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

    def _turn_to_him(self, mic: Mic) -> None:
        """Chamada pelo nome, ela já se vira para ele, sem esperar o fim da frase."""
        mic.named = True
        if self.on_speech_start and not mic.to_her and not self._in_talk:
            self.on_speech_start()

    async def _by_name(self, mic: Mic, said: np.ndarray) -> None:
        text = await asyncio.get_running_loop().run_in_executor(self._ear_pool, self.speech.transcribe, said)
        if self._called.called(text, None) and mic.checked and not mic.named and mic.segmenter.in_turn:
            self._turn_to_him(mic)

    def _new_vad(self):
        if self.make_vad is SileroOnnx and self._vad_session is not None:
            return SileroOnnx(session=self._vad_session)
        return self.make_vad()

    def _mic_step(self, mic: Mic, rate: int, pcm: str, threshold: float | None) -> list[tuple[str, object]]:
        if mic.vad is None:
            mic.vad = self._new_vad()
        if self.by_sound and mic.ear is None:
            mic.ear = Ear(self.name)
        audio = np.frombuffer(base64.b64decode(pcm), "<i2").astype(np.float32) / 32768
        return mic.push(resample(audio, rate, MIC_SR), threshold)

    async def _mic_loop(self, body: Body, worker: _MicWorker) -> None:
        mic = worker.mic
        loop = asyncio.get_running_loop()
        try:
            while True:
                if worker.closed and worker.queue.empty():
                    break
                item = await worker.queue.get()
                if item is None:
                    break
                rate, pcm, to_her = item
                mic.to_her = to_her
                threshold = WHILE_SPEAKING if self._speaking else None
                try:
                    events = await loop.run_in_executor(worker.pool, self._mic_step, mic, rate, pcm, threshold)
                except Exception:
                    log.exception("erro tratando mic")
                    continue
                self._events(body, events, mic.to_her, mic)
                if self._mics.get(body) is mic:
                    if self.by_sound:
                        if not mic.named and mic.segmenter.in_turn and self.name.heard(mic.note) == 2:
                            log.info("o nome, pelo som: %.1f %.1f", *mic.note)
                            self._turn_to_him(mic)
                    elif self.on_speech_start and not mic.checked and not mic.to_her and not self._in_talk and (said := mic.segmenter.spoken(NAME_MS)) is not None:
                        mic.checked = True
                        self._spawn(self._by_name(mic, said))
                    self._ahead(mic)
            if worker.closed:
                self._events(body, mic.segmenter.flush(mic.clock), mic.to_her, None)
        finally:
            worker.pool.shutdown(wait=False, cancel_futures=True)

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
            worker = self._mic_workers.get(body)
            if worker is None:
                mic = Mic()
                self._mics[body] = mic
                queue: asyncio.Queue[tuple[int, str, bool] | None] = asyncio.Queue(maxsize=MIC_QUEUE_MAX)
                pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="mic")
                worker = _MicWorker(mic, queue, pool)
                self._mic_workers[body] = worker
                worker.task = self._spawn(self._mic_loop(body, worker))
            try:
                worker.queue.put_nowait((rate, msg.get("pcm", ""), msg.get("to_her") is True))
            except asyncio.QueueFull:
                log.debug("fila do microfone cheia; descartando quadro")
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
            self._spawn(self._so_far(mic, mic.early))

    async def _so_far(self, mic: Mic, early: asyncio.Future) -> None:
        """O que ela já entendeu, enquanto ele fala: é a prova de que ela escuta."""
        text = await asyncio.shield(early)
        if text and mic.segmenter.in_turn and (mic.to_her or mic.named or self._in_talk) and not self.teaching:
            self.server.broadcast({"t": "hearing", "text": text})

    async def _judge(self, mic: Mic, early: asyncio.Future, said: np.ndarray) -> None:
        """Quanto esperar nesta pausa: a entonação diz se ele terminou."""
        done = await asyncio.get_running_loop().run_in_executor(self._turn_pool, self.speech.ended, said)
        if done is not None and mic.early is early and not self.teaching:
            mic.patience = DONE_MS if done >= HALF else THINKING_MS

    def _on_leave(self, body: Body) -> None:
        mic = self._mics.pop(body, None)
        worker = self._mic_workers.pop(body, None)
        if worker is not None:
            worker.closed = True
            try:
                worker.queue.put_nowait(None)
            except asyncio.QueueFull:
                pass
        elif mic:
            self._events(body, mic.segmenter.flush(mic.clock), mic.to_her, None)

    def _events(self, body: Body, events: list[tuple[str, object]], to_her: bool, mic: Mic | None = None) -> None:
        for kind, value in events:
            if self.teaching:
                self._in_class(mic, kind, value)
                continue
            to_her = to_her or self._in_talk or bool(mic and mic.named and not self.by_sound)
            sound = self.name.heard(mic.note) if self.by_sound and mic else None
            if kind != "start" and mic:
                mic.named = mic.checked = False
            if kind == "start" and to_her and self.on_speech_start:
                self.on_speech_start()
            elif kind == "drop":
                self._nothing()
            elif kind == "end":
                self._spawn(self._transcribe(body, value.audio, time.monotonic(), to_her, mic.early if mic else None, sound, mic.call(value) if mic else None))

    @property
    def listening(self) -> bool:
        """Um painel está com o microfone aberto: o programa que escuta é a página dela."""
        return any(body.kind == "painel" for body in self._mics)

    @property
    def _in_talk(self) -> bool:
        return not self._called or self.teaching or time.monotonic() < self._talking_until

    def _nothing(self) -> None:
        if self.on_speech_nothing:
            self.on_speech_nothing()

    async def _transcribe(self, body: Body, audio: np.ndarray, ended_at: float, to_her: bool, early: asyncio.Future | None, sound: int | None, call: np.ndarray | None) -> None:
        text = await (early or asyncio.get_running_loop().run_in_executor(self._ear_pool, self.speech.transcribe, audio))
        log.info("ouvi %.1f s em %.2f s", audio.size / MIC_SR, time.monotonic() - ended_at)
        called = bool(self._called) and self._called.called(text, sound)
        if self.by_sound:
            self._remember(called and sound == 2 and self._called.says(text) == 2, called, sound, call, audio.size / MIC_SR)
        if called and (sound == 2 or self._called.says(text) > 0):
            text = self._called.named(text)
        if len(text) < 2 or not (to_her or called):
            self._nothing()
            return
        body.used_at = time.monotonic()
        if self.lesson and TEACH.search(text):
            self._teach(self.lesson.start())
        elif self.name and FORGET.search(text):
            self.name.forget()
            self._teach(FORGOT)
        else:
            self.server.broadcast({"t": "heard", "text": text})
            self._utter(text, ended_at)

    # --- o jeito dele de chamar ----------------------------------------
    @property
    def teaching(self) -> bool:
        return bool(self.lesson and self.lesson.on)

    def _remember(self, certain: bool, called: bool, sound: int | None, call: np.ndarray | None, seconds: float) -> None:
        """Só o que o som e o texto confirmam juntos vira exemplo; e o que ela perdeu, se ele repetiu logo depois."""
        missed, self._missed = self._missed, None
        if self.name.his is None or call is None:
            return
        if certain:
            ready = self.name.confirm(call)
            if missed and time.monotonic() - missed[0] < AGAIN_S:
                ready = self.name.confirm(missed[1])
            self._spawn(asyncio.to_thread(self.name.learn if ready else self.name.save))
        elif not called and sound == 1 and seconds < 3:
            self._missed = time.monotonic(), call

    def _teach(self, line: str) -> None:
        self._talking_until = time.monotonic() + ANSWERING_S
        self.server.broadcast(self.attending())
        if self.on_line:
            self.on_line(line)

    def _in_class(self, mic: Mic | None, kind: str, value) -> None:
        if self._waiting:
            self._waiting.cancel()
            self._waiting = None
        if kind == "start":
            # Por cima do pedido pode ser o eco dela: não conta como tomada, e não a interrompe.
            mic.over = bool(self._speaking)
            if not mic.over and self.on_speech_start:
                self.on_speech_start()
        elif kind == "end":
            self._spawn(self._take(value.audio, mic is None or mic.over, mic and mic.early))
        else:
            self._nothing()
            self._wait_for_him()

    async def _take(self, audio: np.ndarray, over: bool, early: asyncio.Future | None) -> None:
        loop = asyncio.get_running_loop()
        text = await (early or loop.run_in_executor(self._ear_pool, self.speech.transcribe, audio))
        if not self.teaching:
            return
        if over and not self.lesson.stops(text):
            self._wait_for_him()
            return
        if over and self.on_speech_start:
            self.on_speech_start()      # mandou parar no meio do pedido: ela se cala antes de responder
        line = await loop.run_in_executor(self._turn_pool, self.lesson.take, audio, text)
        self._teach(line)
        if line == DONE:
            await asyncio.to_thread(self.name.learn)

    def _wait_for_him(self) -> None:
        """Ela já pediu: se ele não disser nada, ela repete, e depois dá um tempo."""
        if self.teaching and not self._speaking and not self._waiting:
            self._waiting = asyncio.get_running_loop().call_later(WAIT_S, self._no_take)

    def _no_take(self) -> None:
        self._waiting = None
        if self.teaching and not self._speaking:
            self._teach(self.lesson.silence())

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
            self._wait_for_him()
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
