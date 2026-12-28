"""Fala e escuta em CPU, sem torch: Supertonic (TTS), Parakeet v3 (STT) e Silero (VAD), todos ONNX."""

from __future__ import annotations

import logging
import os
from functools import lru_cache
from pathlib import Path

import numpy as np

from ..voice.audio import FRAME, MIC_SR
from ..voice.lipsync import LipSyncConfig, VISEMES, resample, viseme_track
from .articulate import mouth_track
from ..voice.tts.base import style_for, to_float32

log = logging.getLogger("companion.speech")
OUT_RATE = 24000
FPS = 60


def models_dir() -> Path:
    return Path(os.environ.get("PI_AVATAR_MODELS") or Path.home() / ".cache" / "pi-avatar")


class SileroOnnx:
    """Silero VAD direto no onnxruntime: o pacote silero-vad exige torch, que na VM ARM pesa 1 GB para nada."""

    CONTEXT = 64

    def __init__(self, path: Path | None = None):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = opts.inter_op_num_threads = 1
        self._session = ort.InferenceSession(str(path or models_dir() / "silero_vad.onnx"), opts, providers=["CPUExecutionProvider"])
        self.reset()

    def reset(self) -> None:
        self._state = np.zeros((2, 1, 128), np.float32)
        self._context = np.zeros(self.CONTEXT, np.float32)

    def __call__(self, frame: np.ndarray) -> float:
        x = np.concatenate([self._context, frame.astype(np.float32)])
        prob, self._state = self._session.run(None, {"input": x[None], "state": self._state, "sr": np.array(MIC_SR, np.int64)})
        self._context = x[-self.CONTEXT:]
        return float(prob[0, 0])


class Speech:
    """Carrega cada modelo no primeiro uso. `synth` e `transcribe` bloqueiam: rode numa thread."""

    def __init__(self, voice: str = "F1", steps: int = 5, threads: int = 2, neural=None):
        self.neural = neural
        self.voice, self.steps, self.threads = voice, steps, threads
        self._tts = self._style = self._stt = None
        self._short = lru_cache(64)(self._make)

    def warm(self, texts: tuple[str, ...] = ("Oi.",)) -> None:
        """Carrega os modelos e deixa prontas as falas curtas que cobrem o silêncio."""
        for text in texts:
            self.synth(text, "neutral")
        self.transcribe(np.zeros(MIC_SR, np.float32))

    def synth(self, text: str, emotion: str, lang: str = "pt") -> tuple[np.ndarray, list[list[float]]]:
        """PCM int16 mono a OUT_RATE e a boca a FPS. Fala curta se repete muito: fica guardada."""
        return (self._short if len(text) <= 24 else self._make)(text, emotion, lang)

    def _make(self, text: str, emotion: str, lang: str) -> tuple[np.ndarray, list[list[float]]]:
        audio, mouth = None, None
        if self.neural:
            try:
                audio, words = self.neural.synth(text, emotion, lang, OUT_RATE)
                mouth = mouth_track(audio, OUT_RATE, words, FPS)
            except Exception as exc:  # sem rede ou serviço fora: a voz local cobre, em vez de ela ficar muda
                log.warning("voz neural falhou (%s: %s); uso a local", type(exc).__name__, exc)
        if audio is None:
            audio = self._local(text, emotion, lang)
        mouth = mouth or [[round(f[v], 2) for v in VISEMES] for f in viseme_track(audio, OUT_RATE, LipSyncConfig(fps=FPS))]
        return (np.clip(audio, -1, 1) * 32767).astype("<i2"), mouth

    def _local(self, text: str, emotion: str, lang: str) -> np.ndarray:
        if self._tts is None:
            from supertonic import TTS

            self._tts = TTS(auto_download=False, intra_op_num_threads=self.threads)
            self._style = self._tts.get_voice_style(voice_name=self.voice)
        wav, _ = self._tts.synthesize(text, voice_style=self._style, lang=lang, speed=style_for(emotion).speed * 1.05,
                                      total_steps=self.steps)
        return resample(to_float32(wav), self._tts.sample_rate, OUT_RATE)

    def transcribe(self, audio: np.ndarray) -> str:
        if self._stt is None:
            import onnx_asr
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = self.threads + 1
            self._stt = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", models_dir() / "parakeet", quantization="int8", sess_options=opts)
        return str(self._stt.recognize(audio.astype(np.float32), sample_rate=MIC_SR)).strip()


__all__ = ["FPS", "FRAME", "MIC_SR", "OUT_RATE", "SileroOnnx", "Speech", "models_dir"]
