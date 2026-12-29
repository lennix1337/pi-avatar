"""Boca pelo texto: a voz neural diz quando cada palavra soa; as letras dizem a forma, e o volume do áudio diz o quanto abre."""

from __future__ import annotations

import re
import unicodedata

import numpy as np

# aa, ih, ou, ee, oh
SHAPES = {"a": (1, 0, 0, 0, 0), "e": (0.15, 0, 0, 0.85, 0), "i": (0, 0.9, 0, 0.1, 0), "o": (0.1, 0, 0.1, 0, 0.85), "u": (0, 0, 0.95, 0, 0), "y": (0, 0.9, 0, 0.1, 0),
          "w": (0, 0, 0.9, 0, 0), "s": (0, 0.35, 0, 0.1, 0), "z": (0, 0.35, 0, 0.1, 0), "f": (0, 0.2, 0, 0, 0), "v": (0, 0.2, 0, 0, 0), "j": (0, 0, 0.35, 0.1, 0), "x": (0, 0, 0.35, 0.1, 0)}
LIPS = "pbm"
QUIET_LETTER = (0.12, 0.08, 0, 0.12, 0)
LONG = {"a": 1.5, "e": 1.3, "i": 1.1, "o": 1.4, "u": 1.2}
SILENT = re.compile(r"qu(?=[ei])|gu(?=[ei])|^h|(?<=[cnl])h")
LATIN = re.compile(r"[a-z]")


def letters(word: str) -> str:
    plain = unicodedata.normalize("NFD", word.lower())
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    return "".join(c for c in SILENT.sub(lambda m: m[0][0] if m[0][0] in "qg" else "", plain) if LATIN.match(c))


def mouth_track(audio: np.ndarray, rate: int, words: list[tuple[float, float, str]], fps: int) -> list[list[float]] | None:
    """Um quadro por 1/fps. None quando o texto não é latino: aí a forma vem do som."""
    spelled = [(at, length, letters(text)) for at, length, text in words]
    if not any(letters_ for _, _, letters_ in spelled):
        return None
    count = int(np.ceil(audio.size / rate * fps))
    shape, closed = np.zeros((count, 5)), np.zeros(count, bool)
    for at, length, word in spelled:
        if not word:
            continue
        weights = np.array([LONG.get(c, 0.55) for c in word])
        edges = at + np.concatenate([[0], np.cumsum(weights)]) / weights.sum() * length
        for c, begin, end in zip(word, edges, edges[1:]):
            first, last = int(begin * fps), max(int(begin * fps) + 1, int(end * fps))
            shape[first:last] = SHAPES.get(c, QUIET_LETTER)
            if c in LIPS:
                closed[first:max(first + 2, min(last, first + round(0.06 * fps)))] = True
    hop = rate / fps
    level = np.array([np.sqrt(np.mean(audio[int(k * hop):int((k + 1) * hop) + 1] ** 2) + 1e-12) for k in range(count)])
    return paint(shape, closed, level, np.percentile(level[level > 0.01], 85) if (level > 0.01).any() else 1.0, fps)


def paint(shape: np.ndarray, closed: np.ndarray, level: np.ndarray, loud: float, fps: int) -> list[list[float]]:
    """A forma das letras vira movimento de boca: o volume abre, os lábios fecham onde `closed` diz."""
    opening = np.clip(level / loud, 0, 1.1) ** 0.6
    opening[level < 0.008] = 0
    # Coarticulação: a boca já vai para a próxima forma um pouco antes, e não pula de uma vogal para outra.
    kernel = np.hanning(max(3, round(0.07 * fps)) + 2)[1:-1]
    side = len(kernel) // 2
    shape = np.stack([np.convolve(np.pad(column, side, "edge"), kernel / kernel.sum(), "same")[side:side + len(column)] for column in shape.T], axis=1)
    track = np.clip(shape * opening[:, None], 0, 1)
    track[closed] = 0
    return [[round(float(v), 2) for v in frame] for frame in track]
