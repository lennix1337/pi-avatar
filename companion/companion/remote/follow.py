"""Boca pelo texto quando a voz não diz o tempo das palavras: segue as letras pelo som, pedaço a pedaço, enquanto a fala ainda está sendo feita."""

from __future__ import annotations

import re

import numpy as np

from ..voice.lipsync import ANALYSIS_SR, VISEMES, formants, resample, vowel_probs
from .articulate import LIPS, LONG, QUIET_LETTER, SHAPES, letters, paint

WINDOW_S = 0.04
# Medido em 146 palavras com tempo conhecido: metade cai a até 61 ms do certo; ritmo fixo erra 244.
SECONDS = 0.068          # uma letra de peso 1, no ritmo dela
CONSONANT, GLIDE = 0.75, 0.45   # peso de uma consoante e da segunda vogal de um ditongo
GIVE_BACK, TEMPO, SLACK_S = 0.7, 0.03, 0.2   # quanto o ritmo esperado puxa, e a folga dele
SWALLOWED = 0.03         # chance de uma consoante sumir na fala
STOPS, HISS = "pbtdkgcq", "szfxvj"
WORD_GAP, PAUSE = " ", ","
# Quanto dura cada parada, em segundos; as duas podem não existir.
GAPS = {WORD_GAP: 0.03, PAUSE: 0.2}
FLOOR = 0.008


def spell(text: str) -> tuple[str, list[int]]:
    """As letras que soam, com as paradas, e a palavra do texto a que cada uma pertence."""
    out, owner = "", []
    for index, word in enumerate(text.split()):
        piece = letters(word)
        if not piece:
            continue
        piece += PAUSE if re.search(r"[,.;:!?…]", word) else WORD_GAP
        out += piece
        owner += [index] * len(piece)
    return out, owner


class Follower:
    """`mouth` recebe cada pedaço de som, na ordem, e devolve a boca dele. `starts` guarda quando cada palavra do texto soou."""

    def __init__(self, text: str, rate: int, fps: int):
        self.rate, self.fps = rate, fps
        self.letters, self.owner = spell(text)
        n = len(self.letters)
        after_vowel = [i > 0 and c in LONG and self.letters[i - 1] in LONG for i, c in enumerate(self.letters)]
        seconds = np.array([GAPS.get(c) or SECONDS * (GLIDE if glide else LONG.get(c, CONSONANT)) for c, glide in zip(self.letters, after_vowel)])
        leave = np.clip(1 / (seconds * fps), 0.02, 0.9)
        # Sem devolver parte do custo de avançar, o caminho mais barato seria sempre o que fica para trás.
        self._stay, self._leave = np.log1p(-leave), np.log(leave) * (1 - GIVE_BACK)
        spoken = np.where([c in GAPS for c in self.letters], 0.0, seconds)
        self._due = np.cumsum(spoken) - spoken / 2   # quando, no ritmo dela, cada letra soaria, sem contar as paradas
        self._spoke = 0.0
        gap = np.array([c in GAPS for c in self.letters], bool)
        # Pular: uma parada que não houve, ou uma consoante que ela engoliu.
        self._skip = np.where(gap, np.log(0.6), np.where([c in LONG for c in self.letters], -9.0, np.log(SWALLOWED)))
        self._kinds = np.array([0 if c in LONG else 1 if c in HISS else 2 if c in STOPS else 3 if c in GAPS else 4 for c in self.letters])
        self._vowels = np.array([[s / (sum(SHAPES[c]) or 1) for s in SHAPES[c]] if c in LONG else [0.2] * 5 for c in self.letters]).reshape(n, 5)
        self._score = np.full(n, -np.inf)
        if n:
            self._score[0] = 0.0
        self.loud = 0.02
        self.at = 0.0            # segundos de som já recebidos
        self._last = -1
        self.starts: dict[int, float] = {}   # palavra → quando começa a soar

    def _hear(self, audio: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Volume, quanto é voz (e não chiado) e qual vogal parece, por quadro."""
        x = resample(audio, self.rate, ANALYSIS_SR)
        window, hop, count = int(ANALYSIS_SR * WINDOW_S), ANALYSIS_SR / self.fps, max(1, int(np.ceil(audio.size / self.rate * self.fps)))
        x = np.concatenate([np.zeros(window // 2, np.float32), x, np.zeros(window, np.float32)])
        level, voiced, vowels = np.zeros(count), np.zeros(count), np.full((count, 5), 0.2)
        for k in range(count):
            frame = x[int(k * hop):int(k * hop) + window]
            level[k] = np.sqrt(np.mean(frame ** 2) + 1e-12)
            if level[k] < FLOOR:
                continue
            zero = np.mean(np.abs(np.diff(np.signbit(frame).astype(np.int8))))
            voiced[k] = np.clip((0.4 - zero) / 0.25, 0, 1)
            found = formants(frame) if voiced[k] > 0.3 else []
            if len(found) >= 2:
                second = next((f for f in found[1:] if f > found[0] + 250), found[1])
                likely = vowel_probs(found[0], second)
                vowels[k] = [likely[v] for v in VISEMES]
        return level, voiced, vowels

    def mouth(self, audio: np.ndarray) -> list[list[float]]:
        level, voiced, vowels = self._hear(audio)
        path = self._follow(level, voiced, vowels)
        shape = np.array([(0.0,) * 5 if self.letters[i] in GAPS else SHAPES.get(self.letters[i], QUIET_LETTER) for i in path])
        closed = np.zeros(len(path), bool)
        for k, i in enumerate(path):
            if self.letters[i] in LIPS and i != self._last:
                closed[k:k + max(2, round(0.05 * self.fps))] = True
            self._last = i
        self.at += audio.size / self.rate
        return paint(shape, closed, level, self.loud * 0.9, self.fps)

    def _follow(self, level: np.ndarray, voiced: np.ndarray, vowels: np.ndarray) -> list[int]:
        """A letra que soa em cada quadro deste pedaço."""
        self.loud = max(self.loud, float(np.percentile(level, 90)))
        loud = np.clip(level / self.loud, 0, 1)
        n, count = len(self.letters), len(level)
        back = np.zeros((count, n), np.int32)
        score = self._score
        for k in range(count):
            fits = np.stack([
                0.05 + voiced[k] * loud[k] ** 0.5 * (0.35 + 0.65 * (self._vowels @ vowels[k]) * 1.6),
                np.full(n, 0.06 + (1 - voiced[k]) * min(1.0, loud[k] * 4)),
                np.full(n, 0.08 + 0.75 * (1 - loud[k]) ** 2),
                np.full(n, 0.02 + (1 - min(1.0, loud[k] * 6))),
                np.full(n, 0.12 + 0.6 * voiced[k] * (1 - abs(loud[k] - 0.5))),
            ])[self._kinds, np.arange(n)]
            stay, one, two = score + self._stay, np.full(n, -np.inf), np.full(n, -np.inf)
            one[1:] = score[:-1] + self._leave[:-1]
            two[2:] = score[:-2] + self._leave[:-2] + self._skip[1:-1]
            options = np.stack([stay, one, two])
            step = options.argmax(0)
            back[k] = np.arange(n) - step
            self._spoke += (level[k] > FLOOR) / self.fps
            score = options[step, np.arange(n)] + np.log(fits) - TEMPO * ((self._due - self._spoke) / SLACK_S) ** 2
        self._score = score - score.max()
        path, state = [0] * count, int(score.argmax())
        for k in range(count - 1, -1, -1):
            path[k] = state
            state = int(back[k][state])
        for k, letter in enumerate(path):
            if self.letters[letter] not in GAPS:
                self.starts.setdefault(self.owner[letter], self.at + k / self.fps)
        return path
