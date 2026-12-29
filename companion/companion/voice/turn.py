"""Ele terminou a ideia, ou só parou para pensar? O Smart Turn v3 (BSD-2) ouve a entonação e responde."""

from __future__ import annotations

from pathlib import Path

import numpy as np

RATE, SECONDS = 16000, 8
FFT, HOP, MELS = 400, 160, 80


def _filters() -> np.ndarray:
    """Os filtros mel do Whisper (escala de Slaney), 80 × 201."""
    def hz(mel: np.ndarray) -> np.ndarray:
        return np.where(mel < 15, mel * 200 / 3, 1000 * np.exp((mel - 15) * np.log(6.4) / 27))

    top = 15 + np.log(RATE / 2 / 1000) * 27 / np.log(6.4)
    edges = hz(np.linspace(0, top, MELS + 2))
    freqs = np.linspace(0, RATE / 2, FFT // 2 + 1)
    up = (freqs - edges[:-2, None]) / (edges[1:-1] - edges[:-2])[:, None]
    down = (edges[2:, None] - freqs) / (edges[2:] - edges[1:-1])[:, None]
    return np.maximum(0, np.minimum(up, down)) * (2 / (edges[2:] - edges[:-2]))[:, None]


def features(audio: np.ndarray) -> np.ndarray:
    """O que o Whisper vê dos últimos 8 s: 1 × 80 × 800."""
    size = RATE * SECONDS
    x = np.pad(audio[-size:].astype(np.float64), (max(0, size - audio.size), 0))
    x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, FFT // 2, mode="reflect"), FFT)[::HOP][:-1]
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FFT) / FFT)
    power = np.abs(np.fft.rfft(frames * window)) ** 2
    mel = np.log10(np.maximum(_FILTERS @ power.T, 1e-10))
    return ((np.maximum(mel, mel.max() - 8) + 4) / 4).astype(np.float32)[None]


_FILTERS = _filters()


class TurnEnd:
    def __init__(self, path: Path, threads: int = 1):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads, opts.inter_op_num_threads = threads, 1
        self._session = ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])

    def __call__(self, audio: np.ndarray) -> float:
        """De 0 a 1, a chance de ele ter terminado."""
        return float(self._session.run(None, {"input_features": features(audio)})[0].reshape(-1)[0])
