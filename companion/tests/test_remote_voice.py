"""Regressão: streaming de microfone em RemoteVoice não trava o event loop nem atrasa mensagens de controle."""

from __future__ import annotations

import asyncio
import base64
import importlib.util
import threading
import time

import pytest

pytestmark = pytest.mark.skipif(
    importlib.util.find_spec("numpy") is None or importlib.util.find_spec("soundfile") is None,
    reason="extra `voice` não instalado",
)


def _pcm_b64(value: float, frames: int = 1) -> str:
    import numpy as np
    from companion.remote.speech import FRAME

    samples = np.full(FRAME * frames, int(value * 32767), dtype="<i2")
    return base64.b64encode(samples.tobytes()).decode()


def _make_body(kind: str = "pet"):
    from companion.remote.bodies import Body

    body = Body(lambda _text: None, lambda: 0, lambda: None)
    body.kind = kind
    return body


class _FakeSpeech:
    neural = False

    def __init__(self, on_transcribe=None):
        self._on_transcribe = on_transcribe or (lambda _audio: "olá")

    def warm(self, texts=()):
        pass

    def transcribe(self, audio) -> str:
        return self._on_transcribe(audio)

    def ended(self, _audio) -> float | None:
        return None


async def test_mic_streaming_does_not_stall_event_loop_or_control_messages():
    from companion.remote.bodies import BodyServer
    from companion.remote.speech import MIC_SR
    from companion.remote.voice import RemoteVoice

    init_threads: list[int] = []
    call_threads: list[int] = []

    class SlowVad:
        def __init__(self):
            init_threads.append(threading.get_ident())
            time.sleep(0.05)

        def __call__(self, _frame) -> float:
            call_threads.append(threading.get_ident())
            time.sleep(0.05)
            return 0.0

    main_thread = threading.get_ident()
    server = BodyServer("127.0.0.1", 0, 0, "tok")
    halted: list[float] = []
    server.on_halt = lambda: halted.append(time.perf_counter())
    voice = RemoteVoice(server, _FakeSpeech(), SlowVad)
    body = _make_body("pet")
    server.bodies.append(body)

    lags_ms: list[float] = []
    stop = False

    async def heartbeat():
        target = time.perf_counter() + 0.005
        while not stop:
            await asyncio.sleep(0.005)
            now = time.perf_counter()
            lags_ms.append(max(0.0, (now - target) * 1000.0))
            target = now + 0.005

    hb = asyncio.create_task(heartbeat())
    try:
        await asyncio.sleep(0.02)
        chunk = {"t": "mic", "rate": MIC_SR, "pcm": _pcm_b64(0.0)}

        t0 = time.perf_counter()
        server._handle(body, chunk)
        first_cb_ms = (time.perf_counter() - t0) * 1000.0
        assert first_cb_ms < 10.0

        # Envia mais quadros enquanto o VAD ainda está inicializando/inferindo na thread dedicada.
        for _ in range(3):
            server._handle(body, chunk)

        # Mensagens de controle ("halt" e "text") chegam e são atendidas imediatamente.
        t_ctrl = time.perf_counter()
        server._handle(body, {"t": "halt"})
        server._handle(body, {"t": "text", "text": "pare agora"})
        ctrl_ms = (time.perf_counter() - t_ctrl) * 1000.0

        assert len(halted) == 1
        assert ctrl_ms < 10.0
        utt = await asyncio.wait_for(voice._heard.get(), timeout=0.05)
        assert utt.text == "pare agora"

        # Aguarda o worker concluir inicialização + inferência.
        deadline = time.perf_counter() + 2.0
        while len(call_threads) < 4 and time.perf_counter() < deadline:
            await asyncio.sleep(0.01)

        assert len(init_threads) == 1
        assert init_threads[0] != main_thread
        assert len(call_threads) == 4
        assert all(tid == init_threads[0] for tid in call_threads)
        # Nenhum tick do heartbeat de 5 ms deve ficar preso pelos 50 ms do VAD.
        assert max(lags_ms) < 25.0
    finally:
        stop = True
        await hb
        voice._on_leave(body)
        await voice.close()


async def test_mic_utterances_emit_in_fifo_order_and_flush_on_mic_off():
    import numpy as np
    from companion.remote.bodies import BodyServer
    from companion.remote.speech import MIC_SR
    from companion.remote.voice import RemoteVoice

    class EnergySlowVad:
        def __init__(self):
            time.sleep(0.01)

        def __call__(self, frame) -> float:
            time.sleep(0.005)
            return 0.9 if float(np.mean(np.abs(frame))) > 0.1 else 0.0

    def fake_transcribe(audio) -> str:
        peak = float(np.max(np.abs(audio)))
        if peak < 0.35:
            return "primeira"
        if peak < 0.65:
            return "segunda"
        return "terceira"

    server = BodyServer("127.0.0.1", 0, 0, "tok")
    voice = RemoteVoice(server, _FakeSpeech(fake_transcribe), EnergySlowVad)
    body = _make_body("painel")
    server.bodies.append(body)

    try:
        # Fala 1 (~320 ms = 10 quadros) + silêncio (~512 ms = 16 quadros)
        for _ in range(10):
            server._handle(body, {"t": "mic", "rate": MIC_SR, "pcm": _pcm_b64(0.25)})
        for _ in range(16):
            server._handle(body, {"t": "mic", "rate": MIC_SR, "pcm": _pcm_b64(0.0)})

        # Fala 2 (~320 ms) + silêncio (~512 ms)
        for _ in range(10):
            server._handle(body, {"t": "mic", "rate": MIC_SR, "pcm": _pcm_b64(0.50)})
        for _ in range(16):
            server._handle(body, {"t": "mic", "rate": MIC_SR, "pcm": _pcm_b64(0.0)})

        # Fala 3 (~320 ms) encerrada por mic_off (flush no fechamento)
        for _ in range(10):
            server._handle(body, {"t": "mic", "rate": MIC_SR, "pcm": _pcm_b64(0.80)})
        worker = voice._mic_workers[body]
        server._handle(body, {"t": "mic_off"})

        assert not voice.listening
        got = [
            (await asyncio.wait_for(voice._heard.get(), timeout=3.0)).text,
            (await asyncio.wait_for(voice._heard.get(), timeout=3.0)).text,
            (await asyncio.wait_for(voice._heard.get(), timeout=3.0)).text,
        ]
        assert got == ["primeira", "segunda", "terceira"]

        # Garante que o worker encerrou e fechou seu ThreadPoolExecutor.
        if worker.task is not None:
            await asyncio.wait_for(worker.task, timeout=2.0)
        assert worker.pool._shutdown
    finally:
        await voice.close()


async def test_multiple_bodies_process_mics_in_parallel():
    from companion.remote.bodies import BodyServer
    from companion.remote.speech import MIC_SR
    from companion.remote.voice import RemoteVoice

    started = threading.Barrier(2, timeout=2.0)
    tids: set[int] = set()

    class ParallelVad:
        def __init__(self):
            pass

        def __call__(self, _frame) -> float:
            tids.add(threading.get_ident())
            started.wait()
            return 0.0

    server = BodyServer("127.0.0.1", 0, 0, "tok")
    voice = RemoteVoice(server, _FakeSpeech(), ParallelVad)
    pet = _make_body("pet")
    panel = _make_body("painel")
    server.bodies.extend([pet, panel])

    try:
        chunk = {"t": "mic", "rate": MIC_SR, "pcm": _pcm_b64(0.0)}
        server._handle(pet, chunk)
        server._handle(panel, chunk)

        deadline = time.perf_counter() + 2.0
        while len(tids) < 2 and time.perf_counter() < deadline:
            await asyncio.sleep(0.01)

        # A barreira de 2 threads só libera se ambos os corpos rodarem em paralelo em executores distintos.
        assert len(tids) == 2
        assert threading.get_ident() not in tids
    finally:
        await voice.close()
