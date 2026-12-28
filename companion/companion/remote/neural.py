"""Voz neural da Microsoft (edge-tts, sem chave): o texto falado vai para o serviço deles. Uma voz nativa por idioma, no mesmo tom."""

from __future__ import annotations

import concurrent.futures as cf
import io
import re

import numpy as np

from ..voice.lipsync import resample

VOICES = {"en": "en-US-EmmaMultilingualNeural", "es": "es-MX-DaliaNeural", "ja": "ja-JP-NanamiNeural", "fr": "fr-FR-DeniseNeural",
          "it": "it-IT-ElsaNeural", "de": "de-DE-KatjaNeural", "ko": "ko-KR-SunHiNeural", "zh": "zh-CN-XiaoyiNeural"}
SCRIPTS = (("ja", re.compile(r"[\u3040-\u30ff]")), ("ko", re.compile(r"[\uac00-\ud7af]")), ("zh", re.compile(r"[\u4e00-\u9fff]")))
# emoção → (Hz a mais, % de ritmo a mais)
MOODS = {"happy": (12, 4), "excited": (24, 10), "surprised": (22, 5), "teasing": (10, 0), "smug": (-4, -4), "embarrassed": (14, -6),
         "sad": (-18, -14), "angry": (-6, 8), "bored": (-16, -12), "relaxed": (0, -4), "confused": (12, -4)}
QUIET = 0.01
IMPATIENT_S = 0.9   # medido: frases iguais levam de 0,9 a 2,9 s; uma segunda tentativa corta a cauda


class NeuralVoice:
    def __init__(self, voice: str, pitch: int, rate: int):
        self.voice, self.pitch, self.rate = voice, pitch, rate
        self._pool = cf.ThreadPoolExecutor(8)

    def synth(self, *args) -> tuple[np.ndarray, list[tuple[float, float, str]]]:
        """O áudio e as palavras com início e duração em segundos."""
        tries = [self._pool.submit(self._ask, *args)]
        done, _ = cf.wait(tries, IMPATIENT_S)
        if not done or tries[0].exception():
            tries.append(self._pool.submit(self._ask, *args))
        for first in cf.as_completed(tries):
            if not first.exception():
                return first.result()
        return tries[-1].result()

    def _ask(self, text: str, emotion: str, lang: str, out_rate: int) -> tuple[np.ndarray, list[tuple[float, float, str]]]:
        import edge_tts
        import soundfile as sf

        lang = next((name for name, script in SCRIPTS if script.search(text)), lang)
        up, faster = MOODS.get(emotion, (0, 0))
        stream = edge_tts.Communicate(text, VOICES.get(lang, self.voice), pitch=f"{self.pitch + up:+d}Hz", rate=f"{self.rate + faster:+d}%",
                                      boundary="WordBoundary", connect_timeout=4, receive_timeout=8).stream_sync()
        sound, words = io.BytesIO(), []
        for c in stream:
            if c["type"] == "audio":
                sound.write(c["data"])
            else:
                words.append((c["offset"] / 1e7, c["duration"] / 1e7, c["text"]))
        sound.seek(0)
        audio, rate = sf.read(sound, dtype="float32")
        loud = np.flatnonzero(np.abs(audio) > QUIET)
        # O serviço devolve quase um segundo de silêncio no fim: entre frases, viraria uma pausa.
        start = max(0, loud[0] - rate // 20)
        return resample(audio[start:loud[-1] + rate // 6], rate, out_rate), [(max(0.0, at - start / rate), length, text) for at, length, text in words]
