"""Fala e escuta em CPU, sem torch: Supertonic (TTS), Parakeet v3 (STT) e Silero (VAD), todos ONNX."""

from __future__ import annotations

import hashlib
import logging
import os
from pathlib import Path

import numpy as np

from ..voice.audio import FRAME, MIC_SR
from ..voice.lipsync import LipSyncConfig, VISEMES, resample, viseme_track
from .articulate import mouth_track
from ..voice.turn import TurnEnd
from ..voice.tts.base import style_for, to_float32

log = logging.getLogger("companion.speech")
OUT_RATE = 24000
FPS = 60


def models_dir() -> Path:
    return Path(os.environ.get("PI_AVATAR_MODELS") or Path.home() / ".cache" / "pi-avatar")


class SileroOnnx:
    """Silero VAD direto no onnxruntime: o pacote silero-vad exige torch, que na VM ARM pesa 1 GB para nada."""

    CONTEXT = 64

    @staticmethod
    def load_session(path: Path | None = None):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = opts.inter_op_num_threads = 1
        return ort.InferenceSession(str(path or models_dir() / "silero_vad.onnx"), opts, providers=["CPUExecutionProvider"])

    def __init__(self, path: Path | None = None, session=None):
        self._session = session if session is not None else self.load_session(path)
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

    def __init__(self, voice: str = "F1", steps: int = 5, threads: int = 2, neural=None, recorded: dict[str, str] | None = None):
        self.recorded = recorded or {}
        self._ready: dict[str, tuple[np.ndarray, list[list[float]]]] = {}
        self.neural = neural
        self.voice, self.steps, self.threads = voice, steps, threads
        self._tts = self._style = self._stt = self._turn = None

    def warm(self, texts: tuple[str, ...] = ("Oi.",)) -> None:
        """Carrega os modelos e deixa prontas as falas curtas que cobrem o silêncio."""
        self.recorded = {**self.recorded, **{text: "neutral" for text in texts}}
        self.transcribe(np.zeros(MIC_SR, np.float32))
        self.ended(np.zeros(MIC_SR, np.float32))
        for text in [*texts, *self.recorded]:
            self.synth(text, "neutral")

    def synth(self, text: str, emotion: str, lang: str = "pt") -> tuple[np.ndarray, list[list[float]]]:
        """PCM int16 mono a OUT_RATE e a boca a FPS. As aberturas saem do disco."""
        if text in self.recorded and lang == "pt" and self.neural:
            return self._recorded(text)
        return self._make(text, emotion, lang)

    def _recorded(self, text: str) -> tuple[np.ndarray, list[list[float]]]:
        if text not in self._ready:
            name = hashlib.sha1(f"{self.neural.voice}|{self.neural.pitch}|{self.neural.rate}|{self.recorded[text]}|{OUT_RATE}|{FPS}|{text}".encode()).hexdigest()
            file = models_dir() / "frases" / f"{name}.npz"
            if file.exists():
                with np.load(file) as saved:
                    self._ready[text] = saved["audio"], [[round(v, 2) for v in frame] for frame in saved["mouth"].tolist()]
            else:
                try:
                    audio, mouth = self._neural(text, self.recorded[text], "pt")
                except Exception as exc:
                    log.warning("sem gravar %r agora: %s", text, exc)
                    return self._make(text, self.recorded[text], "pt")
                file.parent.mkdir(parents=True, exist_ok=True)
                np.savez_compressed(file, audio=audio, mouth=np.array(mouth, np.float32))
                self._ready[text] = audio, mouth
        return self._ready[text]

    def _neural(self, text: str, emotion: str, lang: str) -> tuple[np.ndarray, list[list[float]]]:
        audio, words = self.neural.synth(text, emotion, lang, OUT_RATE)
        return self._pcm(audio), mouth_track(audio, OUT_RATE, words, FPS) or self.mouth(audio)

    @staticmethod
    def _pcm(audio: np.ndarray) -> np.ndarray:
        return (np.clip(audio, -1, 1) * 32767).astype("<i2")

    @staticmethod
    def mouth(audio: np.ndarray, rate: int = OUT_RATE) -> list[list[float]]:
        return [[round(f[v], 2) for v in VISEMES] for f in viseme_track(audio, rate, LipSyncConfig(fps=FPS))]

    def _make(self, text: str, emotion: str, lang: str) -> tuple[np.ndarray, list[list[float]]]:
        if self.neural:
            try:
                return self._neural(text, emotion, lang)
            except Exception as exc:  # sem rede ou serviço fora: a voz local cobre, em vez de ela ficar muda
                log.warning("voz neural falhou (%s: %s); uso a local", type(exc).__name__, exc)
        audio = self._local(text, emotion, lang)
        return self._pcm(audio), self.mouth(audio)

    def _local(self, text: str, emotion: str, lang: str) -> np.ndarray:
        if self._tts is None:
            from supertonic import TTS

            self._tts = TTS(auto_download=False, intra_op_num_threads=self.threads)
            self._style = self._tts.get_voice_style(voice_name=self.voice)
        wav, _ = self._tts.synthesize(text, voice_style=self._style, lang=lang, speed=style_for(emotion).speed * 1.05,
                                      total_steps=self.steps)
        return resample(to_float32(wav), self._tts.sample_rate, OUT_RATE)

    def ended(self, audio: np.ndarray) -> float | None:
        """A chance de ele ter terminado a ideia; None sem o modelo."""
        path = models_dir() / "smart-turn-v3.2.onnx"
        if self._turn is None and path.exists():
            self._turn = TurnEnd(path)
        return self._turn(audio) if self._turn else None

    def transcribe(self, audio: np.ndarray) -> str:
        if self._stt is None:
            import onnx_asr
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = self.threads + 1
            self._stt = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", models_dir() / "parakeet", quantization="int8", sess_options=opts)
        return str(self._stt.recognize(audio.astype(np.float32), sample_rate=MIC_SR)).strip()


__all__ = ["FPS", "FRAME", "MIC_SR", "OUT_RATE", "SileroOnnx", "Speech", "models_dir"]
